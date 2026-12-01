import { readdir, readFile } from 'node:fs/promises';
import { openDatabase } from './database.mjs';

const directory = new URL('../migrations/', import.meta.url);
const names = (await readdir(directory)).filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
const pool = openDatabase();
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(908115, 14)');
    await client.query('CREATE TABLE IF NOT EXISTS business_migrations (name text PRIMARY KEY)');
    const { rows } = await client.query('SELECT name FROM business_migrations');
    const applied = new Set(rows.map(row => row.name));
    for (const name of names) {
      if (applied.has(name)) continue;
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO business_migrations (name) VALUES ($1)', [name]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  console.log('Business app schema is current.');
} catch {
  console.error('Could not apply Business app migrations. Check the application database.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
