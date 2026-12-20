import { call, DatabricksError, type DatabricksConfig, waitForStatement } from './databricks';

type Row = (string | null)[];
type SqlResult = {
  result?: { data_array?: Row[]; truncated?: boolean };
  manifest?: { total_chunk_count?: number; total_row_count?: number; truncated?: boolean };
};

async function query(config: DatabricksConfig, statement: string): Promise<Row[]> {
  const started = await call(config, 'POST', '/api/2.0/sql/statements', {
    warehouse_id: config.warehouseId, statement, wait_timeout: '30s', on_wait_timeout: 'CONTINUE',
    disposition: 'INLINE', format: 'JSON_ARRAY',
  });
  const result: SqlResult = await waitForStatement(config, started);
  if (!result.result?.data_array && result.manifest?.total_row_count !== 0) {
    throw new DatabricksError(502, 'Databricks returned incomplete premium operations data.');
  }
  const rows = result.result?.data_array ?? [];
  if (result.result?.truncated || result.manifest?.truncated || (result.manifest?.total_chunk_count ?? 1) > 1 ||
      (result.manifest?.total_row_count !== undefined && result.manifest.total_row_count !== rows.length)) {
    throw new DatabricksError(502, 'Databricks returned incomplete premium operations data.');
  }
  return rows;
}

function count(value: string | null | undefined): number {
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new DatabricksError(502, 'Databricks returned invalid premium operations data.');
  }
  return Number(value);
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function table(config: DatabricksConfig, schema: string, name: string): string {
  return `\`${config.catalog}\`.\`${schema}\`.\`${name}\``;
}

export async function getPremiumBatches(config: DatabricksConfig) {
  const bronze = table(config, 'ls_life_dlt_bronze', 'premium_due_raw');
  const silver = table(config, 'ls_life_dlt_silver', 'premium_due');
  const rejects = table(config, 'ls_life_dlt_silver', 'premium_due_rejects');
  const rows = await query(config, `
    WITH received AS (
      SELECT source_batch_id, nullif(trim(provider_id), '') AS provider_id, COUNT(*) AS n, MAX(ingested_at) AS last_arrival
      FROM ${bronze} GROUP BY source_batch_id, nullif(trim(provider_id), '')
    ), validated AS (
      SELECT source_batch_id, provider_id, COUNT(*) AS n FROM ${silver} GROUP BY source_batch_id, provider_id
    ), rejected AS (
      SELECT source_batch_id, provider_id, COUNT(*) AS n FROM ${rejects} GROUP BY source_batch_id, provider_id
    )
    SELECT r.source_batch_id, r.provider_id, CAST(r.n AS STRING), CAST(r.last_arrival AS STRING),
      CAST(COALESCE(v.n, 0) AS STRING), CAST(COALESCE(x.n, 0) AS STRING)
    FROM received r
    LEFT JOIN validated v ON r.source_batch_id <=> v.source_batch_id AND r.provider_id <=> v.provider_id
    LEFT JOIN rejected x ON r.source_batch_id <=> x.source_batch_id AND r.provider_id <=> x.provider_id
    ORDER BY r.last_arrival DESC, r.source_batch_id, r.provider_id LIMIT 101`);
  const batches = rows.map(row => {
    if (row.length !== 6 || !nullableText(row[0]) || !nullableText(row[1]) || !nullableText(row[3])) {
      throw new DatabricksError(502, 'Databricks returned invalid premium operations data.');
    }
    return {
      batchId: row[0], providerId: row[1], received: count(row[2]), lastArrival: row[3],
      currentSilver: count(row[4]), rejected: count(row[5]),
    };
  });
  return { batches: batches.slice(0, 100), more: batches.length > 100 };
}

export async function getPremiumQuality(config: DatabricksConfig) {
  const rejects = table(config, 'ls_life_dlt_silver', 'premium_due_rejects');
  const rows = await query(config, `
    SELECT rule, CAST(COUNT(*) AS STRING), CAST(MAX(silver_updated_at) AS STRING)
    FROM ${rejects} LATERAL VIEW EXPLODE(failed_rules) failures AS rule
    WHERE silver_updated_at >= current_timestamp() - INTERVAL 30 DAYS
    GROUP BY rule ORDER BY COUNT(*) DESC, rule LIMIT 101`);
  const rules = rows.map(row => {
    if (row.length !== 3 || typeof row[0] !== 'string' || !row[0] || !nullableText(row[2])) {
      throw new DatabricksError(502, 'Databricks returned invalid premium operations data.');
    }
    return { rule: row[0], failures: count(row[1]), lastSeen: row[2] };
  });
  return { rules: rules.slice(0, 100), more: rules.length > 100, days: 30 };
}

export async function getPremiumArrivals(config: DatabricksConfig) {
  const bronze = table(config, 'ls_life_dlt_bronze', 'premium_due_raw');
  const rows = await query(config, `
    SELECT nullif(trim(provider_id), ''), CAST(COUNT(*) AS STRING), CAST(COUNT(DISTINCT nullif(trim(source_batch_id), '')) AS STRING),
      CAST(MAX(ingested_at) AS STRING)
    FROM ${bronze} GROUP BY nullif(trim(provider_id), '') ORDER BY MAX(ingested_at) DESC, 1 LIMIT 101`);
  const providers = rows.map(row => {
    if (row.length !== 4 || !nullableText(row[0]) || !nullableText(row[3])) {
      throw new DatabricksError(502, 'Databricks returned invalid premium operations data.');
    }
    return { providerId: row[0], received: count(row[1]), batches: count(row[2]), lastArrival: row[3] };
  });
  return { providers: providers.slice(0, 100), more: providers.length > 100 };
}
