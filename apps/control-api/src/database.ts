import { Pool } from 'pg';

export function createPool() {
  return new Pool({
    connectionString: process.env.DATABASE_URL,
    host: process.env.PGHOST ?? '127.0.0.1',
    user: process.env.PGUSER ?? 'limestreet',
    database: process.env.PGDATABASE ?? 'limestreet',
    password: process.env.PGPASSWORD ?? process.env.POSTGRES_PASSWORD,
    connectionTimeoutMillis: 5_000,
  });
}
