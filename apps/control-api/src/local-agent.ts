import {
  createHash, createPublicKey, generateKeyPairSync, randomBytes, randomUUID,
  sign, timingSafeEqual,
} from 'node:crypto';
import {
  BadRequestException, Body, Controller, Delete, Get, Injectable, Param,
  OnModuleDestroy, OnModuleInit, Post, Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { access } from './auth';
import { createPool } from './database';

type DeviceStatus = 'pending' | 'active' | 'revoked';
type AgentJobStatus = 'pending-consent' | 'queued' | 'delivered' | 'succeeded' | 'failed' | 'revoked';

const allowedTypes = new Set(['reference-release.verify']);
const enrollmentProbe = 'SELECT id, name, public_key, credential_hash, status, created_at, activated_at, revoked_at FROM agent_devices LIMIT 0';

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key])).join(',') + '}';
  }
  return typeof value === 'undefined' ? 'null' : JSON.stringify(value) ?? 'null';
}

export function validateAgentPublicKey(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequestException('Invalid public key');
  if (!value.includes('BEGIN PUBLIC KEY') || value.length > 4096) throw new BadRequestException('Invalid public key');
  try {
    createPublicKey(value);
  } catch {
    throw new BadRequestException('Invalid public key');
  }
  return value;
}

const serverKey = process.env.AGENT_SIGNING_PRIVATE_KEY
  ? {
      privateKey: process.env.AGENT_SIGNING_PRIVATE_KEY,
      publicKey: process.env.AGENT_SIGNING_PUBLIC_KEY ??
        (() => { throw new Error('Configure AGENT_SIGNING_PUBLIC_KEY with AGENT_SIGNING_PRIVATE_KEY'); })(),
    }
  : (() => {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('Configure AGENT_SIGNING_PRIVATE_KEY and AGENT_SIGNING_PUBLIC_KEY in production');
      }
      const pair = generateKeyPairSync('ed25519');
      return {
        privateKey: pair.privateKey,
        publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      };
    })();

@Injectable()
export class LocalAgent implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();

  async onModuleInit() {
    try {
      await this.pool.query(enrollmentProbe);
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  signingPublicKey() {
    return serverKey.publicKey;
  }

  async enroll(actor: string, body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid enrollment');
    const value = body as Record<string, unknown>;
    if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 120) {
      throw new BadRequestException('Invalid device name');
    }
    const publicKey = validateAgentPublicKey(value.publicKey);
    const id = randomUUID();
    const credential = randomBytes(32).toString('base64url');
    await this.pool.query(
      `INSERT INTO agent_devices (id, name, public_key, credential_hash, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [id, value.name.trim(), publicKey, tokenHash(credential)],
    );
    await this.pool.query(
      `INSERT INTO agent_audit (device_id, actor, action, detail)
       VALUES ($1, $2, 'enrolled', '{}'::jsonb)`,
      [id, actor],
    );
    return { id, credential, status: 'pending' as const };
  }

  private async getDevice(id: string) {
    const result = await this.pool.query(
      `SELECT id, name, public_key, credential_hash, status, created_at, activated_at, revoked_at
       FROM agent_devices WHERE id = $1`,
      [id],
    );
    if (!result.rows[0]) throw new BadRequestException('Device not found');
    return result.rows[0];
  }

  private credentialMatches(stored: string, credential: string) {
    const supplied = Buffer.from(tokenHash(credential), 'hex');
    const expected = Buffer.from(stored, 'hex');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  async activate(id: string, credential: unknown) {
    if (typeof credential !== 'string') throw new BadRequestException('Credential required');
    const device = await this.getDevice(id);
    if (device.status === 'revoked') throw new BadRequestException('Device revoked');
    if (!this.credentialMatches(device.credential_hash, credential)) throw new BadRequestException('Invalid credential');
    await this.pool.query(
      `UPDATE agent_devices SET status = 'active', activated_at = COALESCE(activated_at, now())
       WHERE id = $1 AND status != 'revoked'`,
      [id],
    );
    await this.pool.query(
      `INSERT INTO agent_audit (device_id, actor, action, detail)
       VALUES ($1, 'device', 'activated', '{}'::jsonb)`,
      [id],
    );
    return { id, status: 'active' };
  }

  async revoke(id: string, actor: string) {
    await this.getDevice(id);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE agent_devices SET status = 'revoked', revoked_at = now() WHERE id = $1`,
        [id],
      );
      await client.query(
        `UPDATE agent_jobs SET status = 'revoked', updated_at = now()
         WHERE device_id = $1 AND status IN ('pending-consent', 'queued', 'delivered')`,
        [id],
      );
      await client.query(
        `INSERT INTO agent_audit (device_id, actor, action, detail)
         VALUES ($1, $2, 'revoked', '{}'::jsonb)`,
        [id, actor],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { id, status: 'revoked' };
  }

  async consent(id: string, credential: unknown, taskType: unknown, granted: unknown) {
    if (typeof credential !== 'string' || typeof taskType !== 'string' ||
        typeof granted !== 'boolean' || !allowedTypes.has(taskType)) {
      throw new BadRequestException('Invalid consent');
    }
    const device = await this.getDevice(id);
    if (device.status !== 'active' || !this.credentialMatches(device.credential_hash, credential)) {
      throw new BadRequestException('Device not active');
    }
    await this.pool.query(
      `INSERT INTO agent_consents (device_id, task_type, granted, actor)
       VALUES ($1, $2, $3, 'device')
       ON CONFLICT (device_id, task_type) DO UPDATE
       SET granted = EXCLUDED.granted, actor = 'device', created_at = now()`,
      [id, taskType, granted],
    );
    await this.pool.query(
      `INSERT INTO agent_audit (device_id, actor, action, detail)
       VALUES ($1, 'device', 'consent', $2)`,
      [id, { taskType, granted }],
    );
    return { deviceId: id, taskType, granted };
  }

  async submit(id: string, body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid job');
    const value = body as Record<string, unknown>;
    if (typeof value.taskType !== 'string' || !allowedTypes.has(value.taskType) ||
        value.taskVersion !== 1 || !value.input || typeof value.input !== 'object' ||
        Array.isArray(value.input)) throw new BadRequestException('Invalid signed job request');
    const device = await this.getDevice(id);
    if (device.status !== 'active') throw new BadRequestException('Device not active');
    const consent = await this.pool.query(
      `SELECT granted FROM agent_consents WHERE device_id = $1 AND task_type = $2`,
      [id, value.taskType],
    );
    const jobStatus: AgentJobStatus = consent.rows[0]?.granted === true ? 'queued' : 'pending-consent';
    const jobId = randomUUID();
    await this.pool.query(
      `INSERT INTO agent_jobs (id, device_id, task_type, task_version, input, status)
       VALUES ($1, $2, $3, 1, $4, $5)`,
      [jobId, id, value.taskType, value.input, jobStatus],
    );
    await this.pool.query(
      `INSERT INTO agent_audit (device_id, job_id, actor, action, detail)
       VALUES ($1, $2, 'publisher', 'submitted', '{}'::jsonb)`,
      [id, jobId],
    );
    return this.getJob(jobId);
  }

  async poll(id: string, credential: unknown) {
    if (typeof credential !== 'string') throw new BadRequestException('Credential required');
    const device = await this.getDevice(id);
    if (device.status !== 'active' || !this.credentialMatches(device.credential_hash, credential)) {
      throw new BadRequestException('Device not active');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE agent_jobs
         SET status = 'delivered', updated_at = now()
         WHERE id = (
           SELECT j.id FROM agent_jobs j
           JOIN agent_devices d ON d.id = j.device_id
           WHERE j.device_id = $1 AND j.status = 'queued' AND d.status = 'active'
           ORDER BY j.created_at, j.id
           FOR UPDATE SKIP LOCKED
           LIMIT 1
         )
         RETURNING id, device_id, task_type, task_version, input, created_at`,
        [id],
      );
      if (!result.rows[0]) {
        await client.query('COMMIT');
        return null;
      }
      const row = result.rows[0];
      const payload = canonical({
        id: row.id,
        deviceId: row.device_id,
        type: row.task_type,
        version: row.task_version,
        input: row.input,
      });
      const signature = sign(null, Buffer.from(payload), serverKey.privateKey).toString('base64url');
      await client.query(
        `UPDATE agent_jobs SET signature = $2 WHERE id = $1`,
        [row.id, signature],
      );
      await client.query(
        `INSERT INTO agent_audit (device_id, job_id, actor, action, detail)
         VALUES ($1, $2, 'control-plane', 'delivered', '{}'::jsonb)`,
        [id, row.id],
      );
      await client.query('COMMIT');
      return {
        id: row.id,
        deviceId: row.device_id,
        type: row.task_type,
        version: row.task_version,
        input: row.input,
        payload,
        signature,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async complete(id: string, credential: unknown, status: unknown, result: unknown) {
    if (typeof credential !== 'string' || (status !== 'succeeded' && status !== 'failed') ||
        !result || typeof result !== 'object' || Array.isArray(result)) {
      throw new BadRequestException('Invalid completion');
    }
    const job = await this.getJob(id);
    const device = await this.getDevice(job.deviceId);
    if (device.status !== 'active' || !this.credentialMatches(device.credential_hash, credential)) {
      throw new BadRequestException('Device not active');
    }
    if (job.status !== 'delivered') throw new BadRequestException('Job not delivered');
    await this.pool.query(
      `UPDATE agent_jobs SET status = $2, result = $3, updated_at = now()
       WHERE id = $1`,
      [id, status, result],
    );
    await this.pool.query(
      `INSERT INTO agent_audit (device_id, job_id, actor, action, detail)
       VALUES ($1, $2, 'device', $3, $4)`,
      [job.deviceId, id, status, result],
    );
    return this.getJob(id);
  }

  async getJob(id: string) {
    const result = await this.pool.query(
      `SELECT id, device_id, task_type, task_version, input, signature, status, result, created_at, updated_at
       FROM agent_jobs WHERE id = $1`,
      [id],
    );
    if (!result.rows[0]) throw new BadRequestException('Job not found');
    const row = result.rows[0];
    return {
      id: row.id,
      deviceId: row.device_id,
      type: row.task_type,
      version: row.task_version,
      input: row.input,
      signature: row.signature,
      status: row.status,
      result: row.result,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }
}

@Controller('api/v1/agents')
export class LocalAgentController {
  constructor(private readonly agents: LocalAgent) {}

  @access('public')
  @Get('signing-key')
  signingKey() {
    return { publicKey: this.agents.signingPublicKey(), algorithm: 'Ed25519' };
  }

  @access('agent:manage')
  @Post('enrollments')
  enroll(@Req() request: Request, @Body() body: unknown) {
    return this.agents.enroll(request.session?.member ? 'oidc-member' : 'local', body);
  }

  @access('agent:manage')
  @Delete(':id')
  revoke(@Req() request: Request, @Param('id') id: string) {
    return this.agents.revoke(id, request.session?.member ? 'oidc-member' : 'local');
  }

  @access('public')
  @Post(':id/activate')
  activate(@Param('id') id: string, @Body() body: unknown) {
    const credential = body && typeof body === 'object' ? (body as Record<string, unknown>).credential : undefined;
    return this.agents.activate(id, credential);
  }

  @access('public')
  @Post(':id/consent')
  consent(@Param('id') id: string, @Body() body: unknown) {
    const value = body && typeof body === 'object' ? body as Record<string, unknown> : {};
    return this.agents.consent(id, value.credential, value.taskType, value.granted);
  }

  @access('agent:manage')
  @Post(':id/jobs')
  submit(@Param('id') id: string, @Body() body: unknown) {
    return this.agents.submit(id, body);
  }

  @access('public')
  @Post(':id/poll')
  poll(@Param('id') id: string, @Body() body: unknown) {
    const credential = body && typeof body === 'object' ? (body as Record<string, unknown>).credential : undefined;
    return this.agents.poll(id, credential);
  }

  @access('public')
  @Post('jobs/:jobId/complete')
  complete(@Param('jobId') jobId: string, @Body() body: unknown) {
    const value = body && typeof body === 'object' ? body as Record<string, unknown> : {};
    return this.agents.complete(jobId, value.credential, value.status, value.result);
  }
}
