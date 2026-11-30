import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';
import { createPool } from './database';

const directory = join(__dirname, '../migrations');

export async function migrate(pool: Pool) {
  const migrations = (await readdir(directory)).filter(name => /^\d+_.+\.sql$/.test(name)).sort();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(908115, 1)');
    await client.query('CREATE TABLE IF NOT EXISTS registry_migrations (name text PRIMARY KEY)');
    const { rows } = await client.query<{ name: string }>('SELECT name FROM registry_migrations');
    const applied = new Set(rows.map(row => row.name));

    for (const name of migrations) {
      if (applied.has(name)) continue;
      await client.query(await readFile(join(directory, name), 'utf8'));
      await client.query('INSERT INTO registry_migrations (name) VALUES ($1)', [name]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function seed(pool: Pool) {
  await pool.query(await readFile(join(directory, 'seed.sql'), 'utf8'));
}

async function run() {
  const pool = createPool();
  try {
    if (process.argv[2] === 'seed') await seed(pool);
    else await migrate(pool);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  void run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
