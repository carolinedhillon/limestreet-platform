import { BadRequestException, ConflictException, HttpException, Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Actor } from './auth';
import { createPool } from './database';
import { call, DatabricksError, type DatabricksConfig, waitForStatement } from './databricks';

const lock = [908115, 16];
const landingRoot = '/Volumes/workspace/ls_life_landing/provider_files';
const idPattern = /^[a-f0-9-]{36}$/i;
const pollingMilliseconds = 3_000;
const timeoutMilliseconds = 30 * 60_000;

type Event = { at: string; source: string; message: string };
type RunRow = {
  id: string; batch_id: string; requested_count: number; actor_name: string; status: string;
  stage: string; update_id: string | null; received: number | null; validated: number | null;
  rejected: number | null; events: Event[]; created_at: Date; updated_at: Date;
};

function publicRun(row: RunRow) {
  return {
    id: row.id, batchId: row.batch_id, count: row.requested_count, startedBy: row.actor_name,
    status: row.status, stage: row.stage, updateId: row.update_id,
    received: row.received, validated: row.validated, rejected: row.rejected, events: row.events,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function validateCount(body: unknown): number {
  const count = body && typeof body === 'object' && 'count' in body ? body.count : undefined;
  if (!Number.isInteger(count) || typeof count !== 'number' || count < 1 || count > 5000) {
    throw new BadRequestException('Count must be a whole number from 1 to 5,000.');
  }
  if (!body || typeof body !== 'object' || !('confirmed' in body) || body.confirmed !== true) {
    throw new BadRequestException('Confirm the synthetic write and shared pipeline update.');
  }
  return count;
}

function csv(batchId: string, count: number): string {
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    'premium_due_id,policy_id,legal_entity_id,provider_id,coverage_period_start,coverage_period_end,due_date,amount,currency,status,source_batch_id',
  ];
  for (let i = 1; i <= count; i++) {
    lines.push(`${batchId}-${i},POL-${batchId}-${i},LE-DEMO,EXAMPLE-PROVIDER,${today},${today},${today},100.00,GBP,settled,${batchId}`);
  }
  return lines.join('\n') + '\n';
}

async function upload(config: DatabricksConfig, batchId: string, content: string): Promise<void> {
  const path = `${landingRoot}/premium_due/${batchId}.csv`.split('/').map(encodeURIComponent).join('/');
  let response: Response;
  try {
    response = await fetch(`${config.origin}/api/2.0/fs/files${path}?overwrite=false`, {
      method: 'PUT', headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'text/csv' },
      body: content, redirect: 'error', signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new DatabricksError(502, 'The file upload could not be confirmed.');
  }
  if (!response.ok) throw new DatabricksError(502, 'The file upload could not be confirmed.');
}

async function pipelineId(config: DatabricksConfig): Promise<string> {
  const query = new URLSearchParams({ filter: "name LIKE 'ls-life-medallion'", max_results: '100' });
  const list = await call<{ statuses?: { name: string; pipeline_id: string }[]; next_page_token?: string }>(
    config, 'GET', `/api/2.0/pipelines?${query}`,
  );
  const matches = (list.statuses ?? []).filter(item => item.name === 'ls-life-medallion');
  if (list.next_page_token || matches.length !== 1 || !idPattern.test(matches[0].pipeline_id)) {
    throw new DatabricksError(502, 'Could not identify exactly one life-insurance pipeline.');
  }
  const id = matches[0].pipeline_id;
  const detail = await call<{ spec?: { continuous?: boolean; configuration?: Record<string, string> } }>(
    config, 'GET', `/api/2.0/pipelines/${id}`,
  );
  if (config.catalog !== 'workspace' || detail.spec?.continuous !== false ||
      detail.spec.configuration?.['ls_life.landing_path'] !== landingRoot) {
    throw new DatabricksError(503, 'The pipeline does not match the approved synthetic landing configuration.');
  }
  return id;
}

async function evidence(config: DatabricksConfig, batchId: string): Promise<[number, number, number]> {
  if (!/^SIM-[A-F0-9]{32}$/.test(batchId)) throw new Error('Invalid generated batch identifier.');
  const prefix = `\`${config.catalog}\``;
  const statement = [
    `SELECT CAST((SELECT COUNT(*) FROM ${prefix}.\`ls_life_dlt_bronze\`.\`premium_due_raw\` WHERE source_batch_id = '${batchId}') AS STRING),`,
    `CAST((SELECT COUNT(*) FROM ${prefix}.\`ls_life_dlt_silver\`.\`premium_due\` WHERE source_batch_id = '${batchId}') AS STRING),`,
    `CAST((SELECT COUNT(*) FROM ${prefix}.\`ls_life_dlt_silver\`.\`premium_due_rejects\` WHERE source_batch_id = '${batchId}') AS STRING)`,
  ].join(' ');
  const started = await call(config, 'POST', '/api/2.0/sql/statements', {
    warehouse_id: config.warehouseId, statement, wait_timeout: '30s', on_wait_timeout: 'CONTINUE',
    disposition: 'INLINE', format: 'JSON_ARRAY',
  });
  const result = await waitForStatement(config, started);
  const rows: unknown = result.result?.data_array;
  if (!Array.isArray(rows) || rows.length !== 1 || !Array.isArray(rows[0]) || rows[0].length !== 3 ||
      rows[0].some((value: unknown) => typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) {
    throw new DatabricksError(502, 'Could not verify batch evidence.');
  }
  return [Number(rows[0][0]), Number(rows[0][1]), Number(rows[0][2])];
}

@Injectable()
export class PremiumRuns implements OnModuleDestroy {
  private readonly pool = createPool();
  private readonly tasks = new Set<Promise<void>>();

  async onModuleDestroy() {
    await Promise.allSettled([...this.tasks]);
    await this.pool.end();
  }

  private async acquire(): Promise<PoolClient | null> {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1, $2) AS locked', lock);
      if (rows[0].locked) return client;
      client.release();
      return null;
    } catch (error) {
      client.release();
      throw error;
    }
  }

  private async release(client: PoolClient) {
    try { await client.query('SELECT pg_advisory_unlock($1, $2)', lock); }
    finally { client.release(); }
  }

  private async reconcileAbandoned(client: PoolClient) {
    const event = [{ at: new Date().toISOString(), source: 'run', message: 'The server stopped monitoring this run. Check Databricks before acknowledging it.' }];
    await client.query(
      `UPDATE premium_runs SET status = 'uncertain', stage = 'interrupted', events = events || $1::jsonb, updated_at = now()
       WHERE status = 'running'`, [JSON.stringify(event)],
    );
  }

  async latest() {
    const client = await this.acquire();
    if (client) {
      try { await this.reconcileAbandoned(client); }
      finally { await this.release(client); }
    }
    const { rows } = await this.pool.query<RunRow>('SELECT * FROM premium_runs ORDER BY created_at DESC LIMIT 1');
    return { enabled: process.env.FDP_SYNTHETIC_RUNS_ENABLED === 'true', run: rows[0] ? publicRun(rows[0]) : null };
  }

  async start(body: unknown, actor: Actor, config: DatabricksConfig) {
    if (process.env.FDP_SYNTHETIC_RUNS_ENABLED !== 'true') {
      throw new HttpException('Synthetic runs are not enabled on this server.', 503);
    }
    const count = validateCount(body);
    const client = await this.acquire();
    if (!client) throw new ConflictException('Another premium run is active.');
    try {
      await this.reconcileAbandoned(client);
      const active = await client.query("SELECT id FROM premium_runs WHERE status IN ('running', 'uncertain') LIMIT 1");
      if (active.rowCount) throw new ConflictException('A previous run needs review before another can start.');
      const id = randomUUID();
      const batchId = `SIM-${id.replace(/-/g, '').toUpperCase()}`;
      const event = [{ at: new Date().toISOString(), source: 'run', message: `Starting ${count} synthetic premiums.` }];
      const result = await client.query<RunRow>(
        `INSERT INTO premium_runs (id, batch_id, requested_count, actor_subject, actor_name, status, stage, events)
         VALUES ($1, $2, $3, $4, $5, 'running', 'generate', $6::jsonb) RETURNING *`,
        [id, batchId, count, actor.subject, actor.name, JSON.stringify(event)],
      );
      const task = this.execute(client, config, id, batchId, count);
      this.tasks.add(task);
      void task.finally(() => this.tasks.delete(task));
      return publicRun(result.rows[0]);
    } catch (error) {
      await this.release(client);
      throw error;
    }
  }

  async acknowledge(id: string, body: unknown, actor: Actor) {
    if (!idPattern.test(id)) throw new BadRequestException('Invalid run identifier.');
    if (!body || typeof body !== 'object' || !('confirmed' in body) || body.confirmed !== true) {
      throw new BadRequestException('Confirm that the Databricks outcome was checked.');
    }
    const client = await this.acquire();
    if (!client) throw new ConflictException('A premium run is still active.');
    try {
      await this.reconcileAbandoned(client);
      const event = [{ at: new Date().toISOString(), source: 'review', message: `Outcome reviewed by ${actor.name}.` }];
      const result = await client.query<RunRow>(
        `UPDATE premium_runs SET status = 'acknowledged', stage = 'reviewed', events = events || $2::jsonb,
         reviewed_by_subject = $3, reviewed_by_name = $4, reviewed_at = now(), updated_at = now()
         WHERE id = $1 AND status = 'uncertain' RETURNING *`,
        [id, JSON.stringify(event), actor.subject, actor.name],
      );
      if (!result.rows[0]) throw new ConflictException('This run does not need review.');
      return publicRun(result.rows[0]);
    } finally { await this.release(client); }
  }

  private async record(client: PoolClient, id: string, stage: string, source: string, message: string) {
    const event = [{ at: new Date().toISOString(), source, message }];
    await client.query(
      'UPDATE premium_runs SET stage = $2, events = events || $3::jsonb, updated_at = now() WHERE id = $1',
      [id, stage, JSON.stringify(event)],
    );
  }

  private async execute(client: PoolClient, config: DatabricksConfig, id: string, batchId: string, count: number) {
    let remoteWriteAttempted = false;
    try {
      const pipeline = await pipelineId(config);
      const contents = csv(batchId, count);
      await this.record(client, id, 'land', 'generator', `Generated ${count} synthetic premiums for batch ${batchId}.`);
      remoteWriteAttempted = true;
      await upload(config, batchId, contents);
      await this.record(client, id, 'pipeline', 'landing', 'Provider file uploaded. Starting the shared pipeline.');
      const started = await call<{ update_id?: string }>(config, 'POST', `/api/2.0/pipelines/${pipeline}/updates`, {
        full_refresh: false,
        refresh_selection: [
          'workspace.ls_life_dlt_bronze.premium_due_raw',
          'workspace.ls_life_dlt_silver.premium_due',
          'workspace.ls_life_dlt_silver.premium_due_rejects',
          'workspace.ls_life_dlt_gold.premium_summary_by_provider',
          'workspace.ls_life_dlt_gold.premium_collection_by_month',
        ],
      });
      if (!started.update_id || !idPattern.test(started.update_id)) throw new Error('Pipeline start was not confirmed.');
      await client.query('UPDATE premium_runs SET update_id = $2, updated_at = now() WHERE id = $1', [id, started.update_id]);
      await this.record(client, id, 'pipeline', 'pipeline', `Update ${started.update_id} started.`);
      const deadline = Date.now() + timeoutMilliseconds;
      let previous = '';
      while (true) {
        if (Date.now() > deadline) throw new Error('Pipeline monitoring timed out.');
        const response = await call<{ update?: { state?: string } }>(
          config, 'GET', `/api/2.0/pipelines/${pipeline}/updates/${started.update_id}`,
        );
        const state = response.update?.state;
        if (!state || !/^[A-Z_]+$/.test(state)) throw new Error('Invalid pipeline update state.');
        if (state !== previous) {
          await this.record(client, id, 'pipeline', 'pipeline', `Update state: ${state}.`);
          previous = state;
        }
        if (state === 'COMPLETED') break;
        if (['FAILED', 'CANCELED', 'CANCELLED'].includes(state)) throw new Error(`Pipeline update ${state.toLowerCase()}.`);
        await new Promise(resolve => setTimeout(resolve, pollingMilliseconds));
      }
      await this.record(client, id, 'verify', 'pipeline', 'Pipeline update completed. Checking batch observations.');
      const [received, validated, rejected] = await evidence(config, batchId);
      const complete = received === count && validated === count && rejected === 0;
      const event = [{
        at: new Date().toISOString(), source: 'verification',
        message: `Observed ${received} bronze, ${validated} current silver and ${rejected} rejected rows. Gold refresh is workspace-wide.`,
      }];
      await client.query(
        `UPDATE premium_runs SET status = $2, stage = 'finished', received = $3, validated = $4, rejected = $5,
         events = events || $6::jsonb, updated_at = now() WHERE id = $1`,
        [id, complete ? 'completed' : 'uncertain', received, validated, rejected, JSON.stringify(event)],
      );
    } catch (error) {
      const message = error instanceof DatabricksError ? error.message :
        error instanceof Error && /^(Pipeline|Invalid pipeline)/.test(error.message) ? error.message : 'The run could not be completed.';
      const event = [{ at: new Date().toISOString(), source: 'error', message }];
      try {
        await client.query(
          `UPDATE premium_runs SET status = $2, stage = 'stopped', events = events || $3::jsonb, updated_at = now() WHERE id = $1`,
          [id, remoteWriteAttempted ? 'uncertain' : 'failed', JSON.stringify(event)],
        );
      } catch (recordError) {
        console.error('Could not record premium run failure:', recordError);
      }
    } finally {
      try { await this.release(client); }
      catch (error) { console.error('Could not release premium run lock:', error); }
    }
  }
}
