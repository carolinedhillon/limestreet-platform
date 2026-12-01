import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { openDatabase } from './database.mjs';

const port = Number(process.env.PORT ?? '4302');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set PORT to an integer between 1 and 65535.');
const origin = new URL('http://127.0.0.1:' + port);
const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
].map(async ([path, file, type]) => [
  path, { type, bytes: await readFile(new URL('../dist/' + file, import.meta.url)) },
])));
const pool = openDatabase();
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

async function handle(request, response) {
  if (request.headers.host !== origin.host) return json(response, 400, { message: 'Use the local application address.' });
  const path = request.url.split('?')[0];
  if (request.method === 'GET') {
    if (path === '/api/health') {
      await pool.query('SELECT id FROM notes LIMIT 0');
      return json(response, 200, { status: 'healthy' });
    }
    if (path === '/api/notes') {
      const { rows } = await pool.query('SELECT ' + noteFields + ' FROM notes ORDER BY created_at DESC, id LIMIT 50');
      return json(response, 200, rows);
    }
    const asset = assets.get(path);
    if (asset) {
      response.writeHead(200, { 'Content-Type': asset.type });
      return response.end(asset.bytes);
    }
  }
  if (request.method === 'POST' && path === '/api/notes') return addNote(request, response);
  return json(response, 404, { message: 'Page not found.' });
}

const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  void handle(request, response).catch(() => {
    if (!response.headersSent) json(response, 503, { message: 'The application database or request is unavailable.' });
    else response.destroy();
  });
});

try {
  await pool.query('SELECT id FROM notes LIMIT 0');
  await new Promise((resolve, reject) => server.listen(port, '127.0.0.1', resolve).once('error', reject));
} catch {
  await pool.end();
  console.error('Could not start the application. Check the port and database migration.');
  process.exitCode = 1;
}
if (server.listening) {
  console.log('Business app available at ' + origin.origin);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => void pool.end()));
}
