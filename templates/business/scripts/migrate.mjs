import { readFile } from 'node:fs/promises';
import { openDatabase } from './database.mjs';

const migration = await readFile(new URL('../migrations/001_notes.sql', import.meta.url), 'utf8');
const pool = openDatabase();
try {
  await pool.query(migration);
  console.log('Applied notes migration.');
} catch {
  console.error('Could not apply the notes migration. Check the application database.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
