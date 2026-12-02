import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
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

export async function createBusinessAppFixture({ name = 'Business Runtime', legacy = false, packaged = false, ingress = false } = {}) {
  const parent = await mkdtemp(join(tmpdir(), 'limestreet-business-test-'));
  const admin = database.createPool();
  const schema = 'business_test_' + randomBytes(8).toString('hex');
  let worker;
  let proxy;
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
      if (proxy?.listening) await new Promise(resolve => proxy.close(resolve));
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
    const source = join(parent, 'business-runtime');
    const port = await freePort();
    const origin = new URL((packaged ? 'https' : 'http') + '://127.0.0.1:' + port);
    const env = {
      ...process.env, DATABASE_URL: databaseUrl(schema), PORT: String(port),
      AUTH_MODE: 'local', NODE_ENV: 'development', BIND_ADDRESS: '127.0.0.1',
    };
    for (const key of ['APP_ORIGIN', 'TLS_CERT_FILE', 'TLS_KEY_FILE', 'TLS_MODE']) delete env[key];
    let cwd = source;
    let tls;
    if (packaged) {
      cwd = join(parent, 'release');
      execFileSync('npm', ['run', 'package', '--', cwd], { cwd: source });
      assert.deepEqual((await readdir(cwd)).sort(), ['README.md', 'dist', 'migrations', 'package-lock.json', 'package.json', 'scripts']);
      execFileSync('npm', ['ci', '--offline', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd });

      const keyFile = join(parent, 'loopback.key');
      const certFile = join(parent, 'loopback.pem');
      execFileSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
        '-keyout', keyFile, '-out', certFile, '-subj', '/CN=127.0.0.1',
        '-addext', 'subjectAltName=IP:127.0.0.1',
      ], { stdio: 'ignore' });
      tls = { key: await readFile(keyFile), cert: await readFile(certFile) };
      Object.assign(env, { NODE_ENV: 'production', AUTH_MODE: 'oidc', NODE_EXTRA_CA_CERTS: certFile });
      if (ingress) {
        proxy = createHttpsServer(tls, (incoming, outgoing) => {
          const upstream = request({
            host: '127.0.0.1', port, path: incoming.url, method: incoming.method,
            headers: { ...incoming.headers, 'x-forwarded-proto': 'https' },
          }, response => {
            outgoing.writeHead(response.statusCode, response.headers);
            response.pipe(outgoing);
          });
          upstream.on('error', () => { outgoing.writeHead(502); outgoing.end(); });
          incoming.pipe(upstream);
        });
        await new Promise((resolve, reject) => proxy.listen(0, '127.0.0.1', resolve).once('error', reject));
        origin.port = String(proxy.address().port);
        env.TLS_MODE = 'ingress';
      } else {
        env.TLS_CERT_FILE = certFile;
        env.TLS_KEY_FILE = keyFile;
      }
      env.APP_ORIGIN = origin.origin;
    } else {
      // Reuse the already-installed dependencies for the source checkout fixture.
      await symlink(fileURLToPath(new URL('node_modules/', root)), join(cwd, 'node_modules'), 'junction');
      execFileSync(process.execPath, ['scripts/build.mjs'], { cwd, env });
    }
    const migrate = () => execFileSync(process.execPath, ['scripts/migrate.mjs'], { cwd, env });
    if (legacy) await applyLegacyMigration(admin, schema, cwd);
    else migrate();

    async function start(overrides = {}) {
      worker = spawn(process.execPath, ['scripts/server.mjs'], { cwd, env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'ignore'] });
      await Promise.race([
        once(worker.stdout, 'data').then(([message]) => assert.match(message.toString(), /Business app available/)),
        once(worker, 'exit').then(() => { throw new Error('Business app exited during startup'); }),
        delay(6000, undefined, { ref: false }).then(() => { throw new Error('Business app did not start'); }),
      ]);
    }
    return { origin: origin.origin, port, tls, migrate, start, stop, close };
  } catch (error) {
    await close();
    throw error;
  }
}
