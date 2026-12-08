const identifier = /^[A-Za-z_][A-Za-z0-9_]{0,254}$/;
const browsableSchema = /^ls_life_[A-Za-z0-9_]+$/;
const recordLimit = 100;
const requestTimeoutMs = 60_000;
const queryTimeoutMs = 90_000;

export class DatabricksError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type DatabricksConfig = { origin: string; token: string; warehouseId: string; catalog: string };

export function databricksConfig(env: NodeJS.ProcessEnv = process.env): DatabricksConfig | null {
  const { DATABRICKS_HOST, DATABRICKS_TOKEN, DATABRICKS_WAREHOUSE_ID, DATABRICKS_CATALOG = 'workspace' } = env;
  if (!DATABRICKS_HOST || !DATABRICKS_TOKEN || !DATABRICKS_WAREHOUSE_ID) return null;
  const host = new URL(DATABRICKS_HOST);
  if (host.protocol !== 'https:' || host.pathname !== '/' || host.username || host.password || host.search || host.hash) {
    throw new Error('Set DATABRICKS_HOST to an HTTPS workspace address without a path.');
  }
  if (!identifier.test(DATABRICKS_CATALOG)) throw new Error('Set DATABRICKS_CATALOG to a plain catalog name.');
  return { origin: host.origin, token: DATABRICKS_TOKEN, warehouseId: DATABRICKS_WAREHOUSE_ID, catalog: DATABRICKS_CATALOG };
}

// Errors carry generic messages only, so the token and Databricks error details never reach the browser.
export async function call<T = any>(config: DatabricksConfig, method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(config.origin + path, {
      method,
      headers: {
        Authorization: `Bearer ${config.token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch {
    throw new DatabricksError(502, 'Databricks did not respond.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 404) throw new DatabricksError(404, 'Not found.');
  if (!response.ok) throw new DatabricksError(502, 'Databricks request failed.');
  return data;
}

async function listAll(config: DatabricksConfig, path: string, key: string, params: Record<string, string>) {
  const items: any[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({ ...params, ...(pageToken ? { page_token: pageToken } : {}) });
    const data = await call(config, 'GET', `${path}?${query}`);
    items.push(...(data[key] ?? []));
    pageToken = data.next_page_token;
  } while (pageToken);
  return items;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

function describeTable(table: any) {
  return {
    name: table.name,
    fullName: table.full_name,
    tableType: table.table_type,
    comment: table.comment || null,
    columns: (table.columns ?? [])
      .slice()
      .sort((a: any, b: any) => a.position - b.position)
      .map((column: any) => ({
        name: column.name,
        type: column.type_text,
        nullable: column.nullable !== false,
        comment: column.comment || null,
      })),
  };
}

export async function browseSchema(config: DatabricksConfig) {
  const schemas = (await listAll(config, '/api/2.1/unity-catalog/schemas', 'schemas', { catalog_name: config.catalog }))
    .filter((schema) => browsableSchema.test(schema.name))
    .sort(byName);
  const browsed = await Promise.all(schemas.map(async (schema) => {
    const tables = await listAll(config, '/api/2.1/unity-catalog/tables', 'tables', {
      catalog_name: config.catalog,
      schema_name: schema.name,
    });
    return { name: schema.name, comment: schema.comment || null, tables: tables.map(describeTable).sort(byName) };
  }));
  return { catalog: config.catalog, schemas: browsed };
}

export async function waitForStatement(config: DatabricksConfig, statement: any) {
  const deadline = Date.now() + queryTimeoutMs;
  let current = statement;
  while (['PENDING', 'RUNNING'].includes(current.status?.state)) {
    if (Date.now() > deadline) {
      await call(config, 'POST', `/api/2.0/sql/statements/${current.statement_id}/cancel`).catch(() => {});
      throw new DatabricksError(504, 'The query took too long.');
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
    current = await call(config, 'GET', `/api/2.0/sql/statements/${current.statement_id}`);
  }
  if (current.status?.state !== 'SUCCEEDED') throw new DatabricksError(502, 'Databricks query failed.');
  return current;
}

// Returns null when the table does not exist. Identifiers are checked before they reach SQL.
export async function readRecords(config: DatabricksConfig, schema: string, table: string) {
  if (!browsableSchema.test(schema) || !identifier.test(table)) return null;
  const fullName = `${config.catalog}.${schema}.${table}`;
  try {
    await call(config, 'GET', `/api/2.1/unity-catalog/tables/${fullName}`);
  } catch (error) {
    if (error instanceof DatabricksError && error.status === 404) return null;
    throw error;
  }
  const statement = await call(config, 'POST', '/api/2.0/sql/statements', {
    warehouse_id: config.warehouseId,
    statement: `SELECT * FROM \`${config.catalog}\`.\`${schema}\`.\`${table}\` LIMIT ${recordLimit}`,
    wait_timeout: '30s',
    on_wait_timeout: 'CONTINUE',
    disposition: 'INLINE',
    format: 'JSON_ARRAY',
  });
  const result = await waitForStatement(config, statement);
  return {
    columns: result.manifest.schema.columns.map((column: { name: string }) => column.name),
    rows: result.result?.data_array ?? [],
    limit: recordLimit,
  };
}
