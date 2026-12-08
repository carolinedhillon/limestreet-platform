import { call, DatabricksError, type DatabricksConfig, waitForStatement } from './databricks';

const pipelineName = 'ls-life-medallion';
const domains = ['premium_due', 'product', 'policy', 'claim', 'provider_invoice', 'financial_transaction'] as const;
const pageSize = 20;

type PipelineStatus = { pipeline_id: string; name: string; state: string };
type PipelineList = { statuses?: PipelineStatus[]; next_page_token?: string };
type Update = { update_id: string; state: string; creation_time?: number | string; start_time?: string; end_time?: string };
type Event = { timestamp?: string; event_type?: string; origin?: { update_id?: string } };
type Page<T> = { updates?: T[]; events?: T[]; next_page_token?: string };
type SqlResult = { result?: { data_array?: (string | null)[][] } };

function isoDate(value: string | number | undefined): string | null {
  if (value === undefined || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function getPipeline(config: DatabricksConfig) {
  let token: string | undefined;
  const found: PipelineStatus[] = [];
  for (let page = 0; page < 20; page++) {
    const query = new URLSearchParams({ filter: `name LIKE '${pipelineName}'`, max_results: '100' });
    if (token) query.set('page_token', token);
    const result = await call<PipelineList>(config, 'GET', `/api/2.0/pipelines?${query}`);
    found.push(...(result.statuses ?? []).filter(item => item.name === pipelineName));
    token = result.next_page_token;
    if (!token) break;
  }
  if (token) throw new DatabricksError(502, 'The pipeline list is incomplete.');
  if (found.length > 1) throw new DatabricksError(502, 'Multiple life-insurance pipelines have the same name.');
  const pipeline = found[0];
  if (!pipeline) return { pipeline: null };
  if (!/^[a-f0-9-]{36}$/i.test(pipeline.pipeline_id)) throw new DatabricksError(502, 'Databricks returned an invalid pipeline identifier.');

  const path = `/api/2.0/pipelines/${pipeline.pipeline_id}`;
  const updateQuery = new URLSearchParams({ max_results: String(pageSize) });
  const eventQuery = new URLSearchParams({ max_results: String(pageSize), filter: "level='ERROR'" });
  const [updates, errors] = await Promise.all([
    call<Page<Update>>(config, 'GET', `${path}/updates?${updateQuery}`),
    call<Page<Event>>(config, 'GET', `${path}/events?${eventQuery}`),
  ]);
  return {
    pipeline: {
      name: pipeline.name,
      state: pipeline.state,
      url: `${config.origin}/pipelines/${pipeline.pipeline_id}`,
      updates: (updates.updates ?? []).map(update => ({
        id: update.update_id,
        state: update.state,
        createdAt: isoDate(update.creation_time),
        startedAt: isoDate(update.start_time),
        endedAt: isoDate(update.end_time),
      })),
      moreUpdates: !!updates.next_page_token,
      errors: (errors.events ?? []).map(event => ({
        at: isoDate(event.timestamp),
        type: event.event_type ?? 'error',
        updateId: event.origin?.update_id ?? null,
      })),
      moreErrors: !!errors.next_page_token,
    },
  };
}

export async function getFeeds(config: DatabricksConfig) {
  const statement = domains.map(domain =>
    `SELECT '${domain}' AS domain, COUNT(*) AS received, MAX(ingested_at) AS latest, ` +
    `(SELECT COUNT(*) FROM \`${config.catalog}\`.\`ls_life_dlt_silver\`.\`${domain}_rejects\`) AS rejected ` +
    `FROM \`${config.catalog}\`.\`ls_life_dlt_bronze\`.\`${domain}_raw\``,
  ).join(' UNION ALL ');
  const started = await call(config, 'POST', '/api/2.0/sql/statements', {
    warehouse_id: config.warehouseId, statement, wait_timeout: '30s', on_wait_timeout: 'CONTINUE',
    disposition: 'INLINE', format: 'JSON_ARRAY',
  });
  const result: SqlResult = await waitForStatement(config, started);
  const rows = result.result?.data_array;
  if (!rows || rows.length !== domains.length) throw new DatabricksError(502, 'Databricks returned incomplete feed totals.');
  const feeds = domains.map(domain => {
    const matches = rows.filter(row => row[0] === domain);
    const row = matches[0];
    if (matches.length !== 1 || row.length !== 4 ||
        typeof row[1] !== 'string' || !/^\d+$/.test(row[1]) ||
        (row[2] !== null && typeof row[2] !== 'string') ||
        typeof row[3] !== 'string' || !/^\d+$/.test(row[3])) {
      throw new DatabricksError(502, 'Databricks returned invalid feed totals.');
    }
    const received = Number(row[1]);
    const rejected = Number(row[3]);
    if (!Number.isSafeInteger(received) || received < 0 || !Number.isSafeInteger(rejected) || rejected < 0) {
      throw new DatabricksError(502, 'Databricks returned invalid feed totals.');
    }
    return { domain, received, lastArrival: row[2], rejected };
  });
  return { feeds };
}
