import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';

const root = new URL('../', import.meta.url);

async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

test('generated Business app rejects cross-origin writes and persists notes across restart', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'limestreet-business-runtime-'));
  const admin = database.createPool();
  const schema = 'business_test_' + randomBytes(8).toString('hex');
  let worker;

  async function stop() {
    if (!worker || worker.exitCode !== null || worker.signalCode !== null) return;
    const stopped = once(worker, 'exit');
    worker.kill();
    await stopped;
  }

  try {
    await admin.query('CREATE SCHEMA ' + schema);
    execFileSync(process.execPath, ['scripts/provision-app.mjs', '--profile', 'business', 'business-runtime', 'Business Runtime', parent], { cwd: root });
    const cwd = join(parent, 'business-runtime');
    // Reuse the already-installed pg for the platform test fixture.
    await symlink(fileURLToPath(new URL('node_modules/', root)), join(cwd, 'node_modules'), 'junction');
    const url = new URL(process.env.DATABASE_URL ?? 'postgresql://127.0.0.1');
    if (!process.env.DATABASE_URL) {
      url.hostname = process.env.PGHOST ?? '127.0.0.1';
      url.port = process.env.PGPORT ?? '5432';
      url.username = process.env.PGUSER ?? 'limestreet';
      url.password = process.env.PGPASSWORD ?? process.env.POSTGRES_PASSWORD ?? '';
      url.pathname = '/' + (process.env.PGDATABASE ?? 'limestreet');
    }
    url.searchParams.set('options', '-c search_path=' + schema);
    const port = await freePort();
    const origin = 'http://127.0.0.1:' + port;
    const env = { ...process.env, DATABASE_URL: url.href, PORT: String(port) };
    execFileSync(process.execPath, ['scripts/migrate.mjs'], { cwd, env });
    execFileSync(process.execPath, ['scripts/build.mjs'], { cwd, env });

    async function start() {
      worker = spawn(process.execPath, ['scripts/server.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] });
      await Promise.race([
        once(worker.stdout, 'data').then(([message]) => assert.match(message.toString(), /Business app available/)),
        once(worker, 'exit').then(() => { throw new Error('Business app exited during startup'); }),
        delay(6000, undefined, { ref: false }).then(() => { throw new Error('Business app did not start'); }),
      ]);
    }

    const post = (body, requestOrigin = origin) => fetch(origin + '/api/notes', {
      method: 'POST', headers: { origin: requestOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    await start();
    assert.equal((await fetch(origin + '/api/health')).status, 200);
    assert.equal((await fetch(origin + '/limestreet.yaml')).status, 404);
    assert.equal((await post('cross-origin', 'https://elsewhere.example')).status, 403);
    assert.equal((await post(' ')).status, 400);
    assert.equal((await post('x'.repeat(5000))).status, 413);
    const response = await post('  Synthetic planning note  ');
    assert.equal(response.status, 201);
    const saved = await response.json();
    assert.equal(saved.body, 'Synthetic planning note');

    await stop();
    execFileSync(process.execPath, ['scripts/migrate.mjs'], { cwd, env });
    await start();
    assert.deepEqual(await (await fetch(origin + '/api/notes')).json(), [saved]);
  } finally {
    await stop();
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
    await rm(parent, { recursive: true, force: true });
  }
});
