import pg from 'pg';

export function openDatabase() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for this application database.');
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
  });
  pool.on('error', () => console.error('PostgreSQL connection unavailable.'));
  return pool;
}
