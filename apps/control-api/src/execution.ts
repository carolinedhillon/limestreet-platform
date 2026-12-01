import { randomUUID } from 'node:crypto';
import {
  BadRequestException, Controller, Body, Get, Injectable, OnModuleDestroy,
  OnModuleInit, Param, Post, Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { access } from './auth';
import { createPool } from './database';

export type ExecutionStatus = 'queued' | 'leased' | 'succeeded' | 'failed' | 'cancelled';
export type ExecutionTask = {
  id: string;
  applicationId: string;
  type: string;
  version: number;
  input: Record<string, unknown>;
  status: ExecutionStatus;
  workerId: string | null;
  leaseExpiresAt: string | null;
  result: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

const taskProbe = 'SELECT id, application_id, task_type, task_version, input, status, worker_id, lease_expires_at, result, created_at, updated_at FROM execution_tasks LIMIT 0';
const allowedTypes = new Map([
  ['reference-release.verify', { version: 1, fields: ['previewUrl', 'expectedSha256'] }],
]);

function toTask(row: any): ExecutionTask {
  return {
    id: row.id,
    applicationId: row.application_id,
    type: row.task_type,
    version: row.task_version,
    input: row.input,
    status: row.status,
    workerId: row.worker_id,
    leaseExpiresAt: row.lease_expires_at?.toISOString() ?? null,
    result: row.result,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function validateSubmission(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid execution submission');
  const value = body as Record<string, unknown>;
  if (typeof value.applicationId !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,62}$/.test(value.applicationId) ||
      typeof value.type !== 'string' ||
      typeof value.input !== 'object' || value.input === null || Array.isArray(value.input)) {
    throw new BadRequestException('Invalid application, task type or input');
  }
  const contract = allowedTypes.get(value.type);
  if (!contract || value.version !== contract.version) throw new BadRequestException('Unsupported task type or version');
  const input = value.input as Record<string, unknown>;
  if (Object.keys(input).length !== contract.fields.length ||
      contract.fields.some(field => typeof input[field] !== 'string' || input[field].length === 0)) {
    throw new BadRequestException('Invalid task input');
  }
  if (value.type === 'reference-release.verify') {
    let previewUrl: URL;
    try {
      previewUrl = new URL(input.previewUrl as string);
    } catch {
      throw new BadRequestException('Invalid preview URL');
    }
    if (previewUrl.protocol !== 'https:' || previewUrl.username || previewUrl.password || previewUrl.search || previewUrl.hash) {
      throw new BadRequestException('Invalid preview URL');
    }
    if (!/^[a-f0-9]{64}$/.test(input.expectedSha256 as string)) throw new BadRequestException('Invalid SHA-256');
  }
  return {
    applicationId: value.applicationId,
    type: value.type,
    version: contract.version,
    input,
  };
}

@Injectable()
export class ExecutionBroker implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();

  async onModuleInit() {
    try {
      await this.pool.query(taskProbe);
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async submit(actor: string, submission: ReturnType<typeof validateSubmission>) {
    const id = randomUUID();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO execution_tasks (id, application_id, task_type, task_version, input, status)
         VALUES ($1, $2, $3, $4, $5, 'queued')`,
        [id, submission.applicationId, submission.type, submission.version, submission.input],
      );
      await client.query(
        `INSERT INTO execution_audit (task_id, actor, action, detail)
         VALUES ($1, $2, 'submitted', $3)`,
        [id, actor, { type: submission.type, version: submission.version }],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return this.get(id);
  }

  async lease(workerId: string) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(workerId)) throw new BadRequestException('Invalid worker');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE execution_tasks
         SET status = 'cancelled', updated_at = now()
         WHERE status = 'leased' AND lease_expires_at <= now()`,
      );
      const result = await client.query(
        `UPDATE execution_tasks
         SET status = 'leased', worker_id = $1, lease_expires_at = now() + interval '2 minutes', updated_at = now()
         WHERE id = (
           SELECT id FROM execution_tasks
           WHERE status = 'queued'
           ORDER BY created_at, id
           FOR UPDATE SKIP LOCKED
           LIMIT 1
         )
         RETURNING id, application_id, task_type, task_version, input, status, worker_id, lease_expires_at, result, created_at, updated_at`,
        [workerId],
      );
      if (!result.rows[0]) {
        await client.query('COMMIT');
        return null;
      }
      await client.query(
        `INSERT INTO execution_audit (task_id, actor, action, detail)
         VALUES ($1, $2, 'leased', '{}'::jsonb)`,
        [result.rows[0].id, workerId],
      );
      await client.query('COMMIT');
      return toTask(result.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async complete(id: string, workerId: string, status: 'succeeded' | 'failed', result: Record<string, unknown>) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        `UPDATE execution_tasks
         SET status = $3, worker_id = $2, result = $4, updated_at = now()
         WHERE id = $1 AND status = 'leased' AND worker_id = $2
           AND lease_expires_at > now()
         RETURNING id, application_id, task_type, task_version, input, status, worker_id, lease_expires_at, result, created_at, updated_at`,
        [id, workerId, status, result],
      );
      if (!updated.rows[0]) throw new BadRequestException('Task is not leased by this worker');
      await client.query(
        `INSERT INTO execution_audit (task_id, actor, action, detail)
         VALUES ($1, $2, $3, $4)`,
        [id, workerId, status, result],
      );
      await client.query('COMMIT');
      return toTask(updated.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async get(id: string) {
    const result = await this.pool.query(
      `SELECT id, application_id, task_type, task_version, input, status, worker_id, lease_expires_at, result, created_at, updated_at
       FROM execution_tasks WHERE id = $1`,
      [id],
    );
    if (!result.rows[0]) throw new BadRequestException('Task not found');
    return toTask(result.rows[0]);
  }

  async audit(id: string) {
    const result = await this.pool.query(
      `SELECT id, task_id, actor, action, detail, created_at
       FROM execution_audit WHERE task_id = $1 ORDER BY id`,
      [id],
    );
    return result.rows.map(row => ({
      id: row.id,
      taskId: row.task_id,
      actor: row.actor,
      action: row.action,
      detail: row.detail,
      createdAt: row.created_at.toISOString(),
    }));
  }
}

@Controller('api/v1/execution')
export class ExecutionController {
  constructor(private readonly broker: ExecutionBroker) {}

  @access('execution:submit')
  @Post('tasks')
  submit(@Req() request: Request, @Body() body: unknown) {
    const actor = request.session?.member ? 'oidc-member' : 'local';
    return this.broker.submit(actor, validateSubmission(body));
  }

  @access('execution:audit')
  @Get('tasks/:id')
  get(@Param('id') id: string) {
    return this.broker.get(id);
  }

  @access('execution:audit')
  @Get('tasks/:id/audit')
  audit(@Param('id') id: string) {
    return this.broker.audit(id);
  }

  @access('execution:worker')
  @Post('lease')
  lease(@Body() body: unknown) {
    if (!body || typeof body !== 'object' || typeof (body as any).workerId !== 'string') {
      throw new BadRequestException('Worker ID required');
    }
    return this.broker.lease((body as any).workerId);
  }

  @access('execution:worker')
  @Post('tasks/:id/complete')
  complete(@Param('id') id: string, @Body() body: unknown) {
    if (!body || typeof body !== 'object') throw new BadRequestException('Invalid completion');
    const value = body as Record<string, unknown>;
    if (typeof value.workerId !== 'string' ||
        (value.status !== 'succeeded' && value.status !== 'failed') ||
        !value.result || typeof value.result !== 'object' || Array.isArray(value.result)) {
      throw new BadRequestException('Invalid completion');
    }
    return this.broker.complete(id, value.workerId, value.status, value.result as Record<string, unknown>);
  }
}
