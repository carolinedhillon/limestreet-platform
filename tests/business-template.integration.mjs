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
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import { clientId, startProvider } from './fixtures/identity-provider.mjs';

const root = new URL('../', import.meta.url);

async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

test('generated Business app persists notes and enforces OIDC application roles', async t => {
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
    const env = { ...process.env, DATABASE_URL: url.href, PORT: String(port), AUTH_MODE: 'local' };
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
    execFileSync(process.execPath, ['scripts/build.mjs'], { cwd, env });

    async function start(overrides = {}) {
      worker = spawn(process.execPath, ['scripts/server.mjs'], { cwd, env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'ignore'] });
      await Promise.race([
        once(worker.stdout, 'data').then(([message]) => assert.match(message.toString(), /Business app available/)),
        once(worker, 'exit').then(() => { throw new Error('Business app exited during startup'); }),
        delay(6000, undefined, { ref: false }).then(() => { throw new Error('Business app did not start'); }),
      ]);
    }

    const post = (body, requestOrigin = origin, cookie) => fetch(origin + '/api/notes', {
      method: 'POST', headers: { origin: requestOrigin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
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
    for (let attempt = 0; attempt < 2; attempt++) {
      execFileSync(process.execPath, ['scripts/migrate.mjs'], { cwd, env });
    }
    await start();
    assert.deepEqual(await (await fetch(origin + '/api/notes')).json(), [saved]);

    await t.test('OIDC distinguishes anonymous, ungranted, reader and editor sessions', async () => {
      await stop();
      const provider = await startProvider({ callbackPath: '/api/auth/callback' });
      try {
        const oidcEnv = {
          AUTH_MODE: 'oidc', OIDC_ISSUER: provider.issuer,
          OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: randomBytes(24).toString('hex'), OIDC_ROLES_CLAIM: 'roles',
        };
        await start(oidcEnv);
        const request = (path, cookie, options = {}) => fetch(origin + path, {
          redirect: 'manual', ...options, headers: { ...options.headers, ...(cookie ? { cookie } : {}) },
        });
        const read = cookie => request('/api/notes', cookie);
        const session = cookie => request('/api/auth/session', cookie).then(response => response.json());

        async function signIn(role, changeCallback = () => {}) {
          const login = await request('/api/auth/login');
          assert.equal(login.status, 302);
          const pending = login.headers.get('set-cookie');
          assert.match(pending, /HttpOnly; SameSite=Lax/);
          const pendingCookie = pending.split(';')[0];
          const authorize = new URL(login.headers.get('location'));
          assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
          authorize.searchParams.set('fixture_role', role);
          const external = await fetch(authorize, { redirect: 'manual' });
          assert.equal(external.status, 302);
          const callback = new URL(external.headers.get('location'));
          changeCallback(callback);
          const finish = () => request(callback.pathname + callback.search, pendingCookie);
          const response = await finish();
          return { response, finish, pendingCookie };
        }

        assert.deepEqual(await session(), { mode: 'oidc', signedIn: false, role: null });
        assert.equal((await read()).status, 401);
        assert.equal((await post('Anonymous note')).status, 401);
        for (const invalid of ['bad-signature', 'wrong-audience', 'wrong-nonce', 'expired']) {
          assert.equal((await signIn(invalid)).response.status, 401, invalid);
        }
        const invalidState = await signIn('business_reader', url => url.searchParams.set('state', 'wrong'));
        assert.equal(invalidState.response.status, 401);
        assert.equal((await invalidState.finish()).status, 401);

        async function member(claim) {
          const { response, finish, pendingCookie } = await signIn(claim);
          assert.equal(response.status, 303);
          assert.equal(response.headers.get('location'), '/');
          const issued = response.headers.getSetCookie().find(value => value.startsWith('lsb_session_'));
          assert.match(issued, /HttpOnly; SameSite=Lax/);
          assert.equal((await finish()).status, 401);
          assert.equal((await read(pendingCookie)).status, 401);
          return issued.split(';')[0];
        }

        const ungranted = await member('registrar');
        assert.deepEqual(await session(ungranted), { mode: 'oidc', signedIn: true, role: null });
        assert.equal((await read(ungranted)).status, 403);
        assert.equal((await post('No role', origin, ungranted)).status, 403);
        const reader = await member('business_reader');
        assert.equal((await session(reader)).role, 'reader');
        assert.deepEqual(await (await read(reader)).json(), [saved]);
        assert.equal((await post('Reader cannot write', origin, reader)).status, 403);
        const editor = await member('business_editor');
        assert.equal((await session(editor)).role, 'editor');
        assert.equal((await post('Wrong origin', 'https://elsewhere.example', editor)).status, 403);
        assert.equal((await post('Editor may write', origin, editor)).status, 201);

        await stop();
        await start(oidcEnv);
        assert.equal((await session(editor)).role, 'editor');
        const logout = await request('/api/auth/logout', editor, { method: 'POST', headers: { origin } });
        assert.equal(logout.status, 204);
        assert.equal((await read(editor)).status, 401);
      } finally {
        await stop();
        await provider.close();
      }
    });
  } finally {
    await stop();
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
    await rm(parent, { recursive: true, force: true });
  }
});
