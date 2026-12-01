import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import database from '../../apps/control-api/dist/database.js';

const root = new URL('../../', import.meta.url);

async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

function databaseUrl(schema) {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://127.0.0.1');
  if (!process.env.DATABASE_URL) {
    url.hostname = process.env.PGHOST ?? '127.0.0.1';
    url.port = process.env.PGPORT ?? '5432';
    url.username = process.env.PGUSER ?? 'limestreet';
    url.password = process.env.PGPASSWORD ?? process.env.POSTGRES_PASSWORD ?? '';
    url.pathname = '/' + (process.env.PGDATABASE ?? 'limestreet');
  }
  url.searchParams.set('options', '-c search_path=' + schema);
  return url.href;
}

async function applyLegacyMigration(admin, schema, cwd) {
  const migration = await readFile(join(cwd, 'migrations/001_notes.sql'), 'utf8');
  const connection = await admin.connect();
  try {
    await connection.query('BEGIN');
    await connection.query('SET LOCAL search_path TO ' + schema);
    await connection.query(migration);
    await connection.query('COMMIT');
  } catch (error) {
    await connection.query('ROLLBACK');
    throw error;
  } finally {
    connection.release();
  }
}

export async function createBusinessAppFixture({ name = 'Business Runtime', legacy = false } = {}) {
  const parent = await mkdtemp(join(tmpdir(), 'limestreet-business-test-'));
  const admin = database.createPool();
  const schema = 'business_test_' + randomBytes(8).toString('hex');
  let worker;
  let schemaCreated = false;

  async function stop() {
    if (!worker || worker.exitCode !== null || worker.signalCode !== null) return;
    const stopped = once(worker, 'exit');
    worker.kill();
    await stopped;
  }

  async function close() {
    try {
      await stop();
      if (schemaCreated) await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await admin.end();
      await rm(parent, { recursive: true, force: true });
    }
  }

  try {
    await admin.query('CREATE SCHEMA ' + schema);
    schemaCreated = true;
    execFileSync(process.execPath, ['scripts/provision-app.mjs', '--profile', 'business', 'business-runtime', name, parent], { cwd: root });
    const cwd = join(parent, 'business-runtime');
    // Reuse the already-installed dependencies for the platform test fixture.
    await symlink(fileURLToPath(new URL('node_modules/', root)), join(cwd, 'node_modules'), 'junction');
    const port = await freePort();
    const origin = 'http://127.0.0.1:' + port;
    const env = { ...process.env, DATABASE_URL: databaseUrl(schema), PORT: String(port), AUTH_MODE: 'local', NODE_ENV: 'development' };
    const migrate = () => execFileSync(process.execPath, ['scripts/migrate.mjs'], { cwd, env });
    if (legacy) await applyLegacyMigration(admin, schema, cwd);
    else migrate();
    execFileSync(process.execPath, ['scripts/build.mjs'], { cwd, env });

    async function start(overrides = {}) {
      worker = spawn(process.execPath, ['scripts/server.mjs'], { cwd, env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'ignore'] });
      await Promise.race([
        once(worker.stdout, 'data').then(([message]) => assert.match(message.toString(), /Business app available/)),
        once(worker, 'exit').then(() => { throw new Error('Business app exited during startup'); }),
        delay(6000, undefined, { ref: false }).then(() => { throw new Error('Business app did not start'); }),
      ]);
    }
    return { origin, migrate, start, stop, close };
  } catch (error) {
    await close();
    throw error;
  }
}
