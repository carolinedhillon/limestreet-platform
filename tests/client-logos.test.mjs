import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import dns from 'node:dns/promises';
import https from 'node:https';
import { test } from 'node:test';
import sharp from 'sharp';
import { ClientLogos, ClientLogosController } from '../apps/control-api/dist/client-logos.js';
import { DriveConnections } from '../apps/control-api/dist/google-drive.js';
import { downloadLogo, findLogoCandidates, imageType } from '../apps/control-api/dist/logo-website.js';

const png = await sharp({ create: { width: 1, height: 1, channels: 4, background: '#fff' } }).png().toBuffer();
const id = '00000000-0000-4000-8000-000000000001';

test('Google sign-in uses server credentials and reports missing configuration', t => {
  const keys = ['GOOGLE_DRIVE_LOGOS_CLIENT_ID', 'GOOGLE_DRIVE_LOGOS_CLIENT_SECRET', 'GOOGLE_DRIVE_LOGOS_CLIENT_FILE'];
  const previous = keys.map(key => process.env[key]);
  t.after(() => keys.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  for (const key of keys) delete process.env[key];
  process.env.GOOGLE_DRIVE_LOGOS_CLIENT_FILE = '/nonexistent/client_secret.json';
  const connections = new DriveConnections({});
  const identity = { mode: 'local', hubOrigin: request => request.get('origin') };
  const controller = new ClientLogosController({}, identity, connections);
  const request = { get: () => 'http://127.0.0.1:4200', headers: {} };
  const response = { cookie() {} };
  assert.deepEqual(controller.status(request), { connected: false, configured: false });
  assert.throws(() => controller.connect(request, response), /not configured/);

  process.env.GOOGLE_DRIVE_LOGOS_CLIENT_ID = 'not-a-client-id';
  process.env.GOOGLE_DRIVE_LOGOS_CLIENT_SECRET = 'server-secret';
  assert.equal(controller.status(request).configured, false);
  assert.throws(() => controller.connect(request, response), /not configured/);
  process.env.GOOGLE_DRIVE_LOGOS_CLIENT_ID = 'configured.apps.googleusercontent.com';
  process.env.GOOGLE_DRIVE_LOGOS_CLIENT_SECRET = ' ';
  assert.throws(() => controller.connect(request, response), /not configured/);
  process.env.GOOGLE_DRIVE_LOGOS_CLIENT_SECRET = 'server-secret';
  assert.deepEqual(controller.status(request), { connected: false, configured: true });
  const { authorizationUrl } = controller.connect(request, response);
  const url = new URL(authorizationUrl);
  assert.equal(url.searchParams.get('client_id'), 'configured.apps.googleusercontent.com');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:4200/api/v1/client-logos/callback');
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive');
  assert.equal(authorizationUrl.includes('server-secret'), false);
  identity.mode = 'oidc';
  request.get = () => 'https://dnp.associates';
  const additional = new URL(controller.connect(request, response).authorizationUrl);
  assert.equal(
    additional.searchParams.get('redirect_uri'),
    'https://dnp.associates/api/v1/client-logos/callback',
  );
});

test('uploads a verified logo to the configured Drive folder and saves its association', async t => {
  const previous = process.env.GOOGLE_DRIVE_LOGOS_FOLDER_ID;
  process.env.GOOGLE_DRIVE_LOGOS_FOLDER_ID = 'folder-1';
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_DRIVE_LOGOS_FOLDER_ID;
    else process.env.GOOGLE_DRIVE_LOGOS_FOLDER_ID = previous;
  });
  let saved;
  const logos = new ClientLogos({});
  logos.pool = {
    async query(sql, params) {
      if (sql.startsWith('SELECT')) return { rows: [{ id, name: 'Lockton', website: null, driveFileId: null, mimeType: null }] };
      saved = params;
      return { rows: [{ id, name: params[1], website: params[2], driveFileId: params[3], mimeType: params[4], sector: params[5] }] };
    },
  };
  let uploadCount = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    uploadCount++;
    assert.match(url, /upload\/drive\/v3\/files/);
    assert.equal(options.headers.Authorization, 'Bearer token');
    assert.ok(options.body.includes(Buffer.from('"parents":["folder-1"]')));
    assert.ok(options.body.includes(png));
    if (uploadCount === 1) assert.ok(options.body.includes(Buffer.from('Lockton-logo')));
    if (uploadCount === 2) assert.ok(options.body.includes(Buffer.from('Lockton')));
    return Response.json({ id: uploadCount === 1 ? 'drive-file-logo' : 'drive-file-favicon' });
  });
  assert.deepEqual(await logos.save({ id, name: 'Lockton', website: 'https://example.com', sector: 'insurance', imageBase64: png.toString('base64'), faviconBase64: png.toString('base64') }, 'token'), {
    id, name: 'Lockton', website: 'https://example.com/', sector: 'insurance', hasLogo: true,
  });
  assert.equal(saved[3], 'drive-file-logo');
  assert.equal(uploadCount, 2);
  assert.equal(saved[4], 'image/png');
  await assert.rejects(logos.save({ id, name: 'Lockton', imageBase64: Buffer.from('bad').toString('base64') }, 'token'), /converted|PNG, JPEG or WebP/);
  await assert.rejects(logos.save({ id, name: 'Lockton', sector: 'retail' }, 'token'), /banking, insurance or other/);
});

test('removes a known client logo record', async () => {
  const logos = new ClientLogos({});
  let deleted = false;
  logos.pool = {
    async query(sql, params) {
      if (sql.startsWith('SELECT')) return {
        rows: [{ id, name: 'Arcadis', website: null, driveFileId: 'drive-file-logo', mimeType: 'image/png' }],
      };
      assert.equal(sql, 'DELETE FROM client_logos WHERE id = $1');
      assert.deepEqual(params, [id]);
      deleted = true;
      return { rows: [] };
    },
  };
  await logos.remove(id);
  assert.equal(deleted, true);
});

test('only serves a file associated with a known company', async () => {
  const logos = new ClientLogos({ folderToken: async () => { throw new Error('must not fetch'); } });
  logos.pool = { query: async () => ({ rows: [] }) };
  await assert.rejects(logos.read(id), /No logo is saved/);
  await assert.rejects(logos.read('arbitrary-drive-id'), /Invalid company ID/);
});

test('finds candidate images on a website using a pinned public address', async t => {
  t.mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  t.mock.method(https, 'request', (options, callback) => {
    assert.equal(options.hostname, '8.8.8.8');
    assert.equal(options.servername, 'company.example');
    const req = new EventEmitter();
    req.end = () => {
      const iconPage = options.path.includes('/brand.png') || options.path.includes('google.com');
      const response = Readable.from([iconPage ? png : Buffer.from('<link rel="icon" sizes="64x64" href="/brand.png"><img src="/other.png">')]);
      response.statusCode = 200;
      response.headers = { 'content-type': iconPage ? 'image/png' : 'text/html' };
      callback(response);
    };
    return req;
  });
  assert.deepEqual(await findLogoCandidates('https://company.example/'), ['https://company.example/brand.png']);
});

test('rejects private addresses, invalid URLs, and unsupported images', async t => {
  await assert.rejects(findLogoCandidates('http://127.0.0.1/'), /public HTTPS/);
  t.mock.method(dns, 'lookup', async () => [{ address: '169.254.169.254', family: 4 }]);
  await assert.rejects(downloadLogo('https://example.com/logo.png'), /public address/);
  assert.throws(() => imageType(Buffer.from('<svg></svg>')), /converted|PNG, JPEG or WebP/);
  assert.equal(imageType(png), 'image/png');
});

test('rejects redirects from a public website to a private network', async t => {
  t.mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  t.mock.method(https, 'request', (_options, callback) => {
    const req = new EventEmitter();
    req.end = () => {
      const response = Readable.from([]);
      response.statusCode = 302;
      response.headers = { location: 'https://127.0.0.1/private' };
      callback(response);
    };
    return req;
  });
  await assert.rejects(findLogoCandidates('https://example.com'), /public HTTPS/);
});
