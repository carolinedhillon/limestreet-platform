import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { openDatabase } from './database.mjs';
import { createIdentity } from './identity.mjs';

const port = Number(process.env.PORT ?? '4302');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set PORT to an integer between 1 and 65535.');
const { APP_ORIGIN, AUTH_MODE, TLS_CERT_FILE, TLS_KEY_FILE, TLS_MODE = 'direct' } = process.env;
if (TLS_MODE !== 'direct' && TLS_MODE !== 'ingress') throw new Error('Set TLS_MODE to direct or ingress.');
const ingress = TLS_MODE === 'ingress';
const bindAddress = process.env.BIND_ADDRESS ?? '127.0.0.1';
const origin = new URL(APP_ORIGIN ?? ('http://127.0.0.1:' + port));
const secure = origin.protocol === 'https:';
if (APP_ORIGIN !== undefined && (!secure || origin.href !== origin.origin + '/')) {
  throw new Error('APP_ORIGIN must be an HTTPS origin without credentials, a path, query, or fragment.');
}
if (secure) {
  if (AUTH_MODE !== 'oidc') throw new Error('HTTPS requires OIDC.');
  if (ingress && (TLS_CERT_FILE || TLS_KEY_FILE)) throw new Error('Remove the TLS files when using ingress termination.');
  if (!ingress && (!TLS_CERT_FILE || !TLS_KEY_FILE)) throw new Error('Direct HTTPS requires both TLS certificate files.');
} else if (ingress || process.env.NODE_ENV === 'production' || bindAddress !== '127.0.0.1' || TLS_CERT_FILE || TLS_KEY_FILE) {
  throw new Error('Production and non-loopback listeners require HTTPS and OIDC.');
}
const tls = secure && !ingress ? { cert: await readFile(TLS_CERT_FILE), key: await readFile(TLS_KEY_FILE) } : null;
const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
].map(async ([path, file, type]) => [
  path, { type, bytes: await readFile(new URL('../dist/' + file, import.meta.url)) },
])));
let identity;
const noteFields = 'id, body, created_at AS "createdAt"';

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function addNote(request, response) {
  if (request.headers.origin !== origin.origin) return json(response, 403, { message: 'Invalid request origin.' });
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    return json(response, 415, { message: 'Use application/json.' });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) {
      request.resume();
      return json(response, 413, { message: 'Request is too large.' });
    }
    chunks.push(chunk);
  }
  let note;
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof body?.body === 'string') note = body.body.trim();
  } catch {
    return json(response, 400, { message: 'Invalid JSON.' });
  }
  if (!note || note.length > 1000 || note.includes('\u0000')) {
    return json(response, 400, { message: 'Enter a note of 1 to 1,000 characters.' });
  }
  const { rows } = await pool.query(
    'INSERT INTO notes (id, body) VALUES ($1, $2) RETURNING ' + noteFields,
    [randomUUID(), note],
  );
  return json(response, 201, rows[0]);
}

async function authorize(request, response, writing) {
  const member = await identity.status(request);
  if (member.role === 'editor' || (!writing && member.role === 'reader')) return true;
  if (!member.signedIn) json(response, 401, { message: 'Sign in to continue.' });
  else json(response, 403, { message: 'This action requires an application role.' });
  return false;
}

async function handle(request, response) {
  if (request.headers.host !== origin.host) return json(response, 400, { message: 'Use the configured application address.' });
  if (ingress && request.headers['x-forwarded-proto'] !== 'https') {
    return json(response, 400, { message: 'Use the HTTPS ingress.' });
  }
  const path = request.url.split('?')[0];
  if (request.method === 'GET') {
    if (path === '/api/health') {
      await pool.query('SELECT id FROM notes LIMIT 0');
      return json(response, 200, { status: 'healthy' });
    }
    if (path === '/api/auth/session') return json(response, 200, await identity.status(request));
    if (identity.mode === 'oidc' && path === '/api/auth/login') return identity.signIn(request, response);
    if (identity.mode === 'oidc' && path === '/api/auth/callback') {
      if (!await identity.finishSignIn(request, response)) return json(response, 401, { message: 'Could not verify sign-in. Start again from the app.' });
      return;
    }
    if (path === '/api/notes') {
      if (!await authorize(request, response, false)) return;
      const { rows } = await pool.query('SELECT ' + noteFields + ' FROM notes ORDER BY created_at DESC, id LIMIT 50');
      return json(response, 200, rows);
    }
    const asset = assets.get(path);
    if (asset) {
      response.writeHead(200, { 'Content-Type': asset.type });
      return response.end(asset.bytes);
    }
  }
  if (request.method === 'POST' && path === '/api/notes') {
    if (await authorize(request, response, true)) return addNote(request, response);
    return;
  }
  if (identity.mode === 'oidc' && request.method === 'POST' && path === '/api/auth/logout') {
    if (request.headers.origin !== origin.origin) return json(response, 403, { message: 'Invalid request origin.' });
    return identity.signOut(request, response);
  }
  return json(response, 404, { message: 'Page not found.' });
}

function serve(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  void handle(request, response).catch(() => {
    if (!response.headersSent) json(response, 503, { message: 'The application database or request is unavailable.' });
    else response.destroy();
  });
}

const options = { requestTimeout: 15_000, headersTimeout: 10_000 };
const server = tls ? createHttpsServer({ ...options, ...tls }, serve) : createHttpServer(options, serve);
const pool = openDatabase();
try {
  await pool.query('SELECT id FROM notes LIMIT 0');
  identity = await createIdentity(pool, origin);
  await new Promise((resolve, reject) => server.listen(port, bindAddress, resolve).once('error', reject));
} catch {
  await pool.end();
  console.error('Could not start the application. Check the port, database migrations, and OIDC configuration.');
  process.exitCode = 1;
}
if (server.listening) {
  console.log('Business app available at ' + origin.origin);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => void pool.end()));
}
