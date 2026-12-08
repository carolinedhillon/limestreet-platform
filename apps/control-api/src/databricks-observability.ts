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
  const rows = result.result?.data_array ?? [];
  if (result.result?.truncated || result.manifest?.truncated || (result.manifest?.total_chunk_count ?? 1) > 1 ||
      (result.manifest?.total_row_count !== undefined && result.manifest.total_row_count !== rows.length)) {
    throw new DatabricksError(502, 'Databricks returned incomplete observability data.');
  }
  return rows;
}

async function workspaceId(config: DatabricksConfig): Promise<string> {
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(config.origin)) {
    throw new DatabricksError(500, 'Databricks workspace address is invalid.');
  }
  const rows = await query(config, `SELECT workspace_id FROM system.access.workspaces_latest
    WHERE lower(regexp_replace(workspace_url, '/+$', '')) = '${config.origin.toLowerCase()}' LIMIT 2`);
  const id = rows[0]?.[0];
  if (rows.length !== 1 || typeof id !== 'string' || !/^\d+$/.test(id)) {
    throw new DatabricksError(502, 'Could not uniquely identify the configured Databricks workspace.');
  }
  return id;
}

function number(value: string | null | undefined): number {
  if (typeof value !== 'string' || value.trim() === '' || !Number.isFinite(Number(value))) {
    throw new DatabricksError(502, 'Databricks returned invalid observability data.');
  }
  return Number(value);
}

export async function getWorkspaceCost(config: DatabricksConfig) {
  const id = await workspaceId(config);
  const rows = await query(config, `SELECT COALESCE(u.billing_origin_product, 'Other'), u.usage_unit,
      CASE WHEN p.pricing.effective_list.default IS NULL THEN NULL ELSE p.currency_code END,
      CAST(SUM(u.usage_quantity) AS STRING),
      CAST(SUM(u.usage_quantity * p.pricing.effective_list.default) AS STRING), CAST(COUNT(*) AS STRING)
    FROM system.billing.usage u
    LEFT JOIN system.billing.list_prices p
      ON u.account_id = p.account_id AND u.cloud = p.cloud AND u.sku_name = p.sku_name
      AND u.usage_unit = p.usage_unit AND p.currency_code = 'USD'
      AND u.usage_end_time >= p.price_start_time
      AND (p.price_end_time IS NULL OR u.usage_end_time < p.price_end_time)
    WHERE u.workspace_id = '${id}' AND u.usage_date >= date_sub(current_date(), 29)
      AND u.usage_date <= current_date()
    GROUP BY 1, 2, 3 ORDER BY 1, 2, 3 LIMIT 201`);
  if (rows.length > 200) throw new DatabricksError(502, 'Databricks returned too many cost groups.');
  const groups = rows.map(row => {
    if (row.length !== 6 || !row[0] || !row[1] || (row[2] !== null && row[2] !== 'USD')) {
      throw new DatabricksError(502, 'Databricks returned invalid cost data.');
    }
    return {
      product: row[0], unit: row[1], currency: row[2], quantity: number(row[3]),
      listCost: row[4] === null ? null : number(row[4]), records: number(row[5]),
    };
  });
  return { groups };
}

export async function getWorkspacePerformance(config: DatabricksConfig) {
  const id = await workspaceId(config);
  const rows = await query(config, `SELECT COALESCE(compute.type, 'UNKNOWN'),
      COALESCE(compute.warehouse_id, ''),
      CAST(COUNT(*) AS STRING), CAST(COUNT_IF(execution_status = 'FAILED') AS STRING),
      CAST(AVG(total_duration_ms) AS STRING), CAST(percentile_approx(total_duration_ms, 0.95) AS STRING)
    FROM system.query.history
    WHERE workspace_id = '${id}' AND start_time >= current_timestamp() - INTERVAL 7 DAYS
    GROUP BY 1, 2 ORDER BY COUNT(*) DESC LIMIT 201`);
  if (rows.length > 200) throw new DatabricksError(502, 'Databricks returned too many performance groups.');
  const groups = rows.map(row => {
    if (row.length !== 6 || !row[0] || row[1] === null) {
      throw new DatabricksError(502, 'Databricks returned invalid performance data.');
    }
    const count = number(row[2]);
    const failed = number(row[3]);
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(failed) || failed < 0 || failed > count) {
      throw new DatabricksError(502, 'Databricks returned invalid performance data.');
    }
    return {
      computeType: row[0], warehouseId: row[1] || null, count, failed,
      averageMs: row[4] === null ? null : number(row[4]),
      p95Ms: row[5] === null ? null : number(row[5]),
    };
  });
  return { groups };
}
