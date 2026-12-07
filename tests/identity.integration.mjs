import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import test from 'node:test';
import api from '../apps/control-api/dist/main.js';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import { clientId, startProvider } from './fixtures/identity-provider.mjs';

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

function referenceFixture() {
  const first = 'a'.repeat(40);
  const next = 'b'.repeat(40);
  const altered = 'c'.repeat(40);
  const pages = new Map();
  for (const commit of [first, next, altered]) {
    const name = 'preview/' + commit + '/index.html';
    const body = Buffer.from(commit);
    pages.set(name, {
      body,
      object: {
        name, etag: commit, modifiedAt: '2026-11-30T12:00:00.000Z',
        metadata: { sha256: createHash('sha256').update(commit === altered ? first : body).digest('hex') },
      },
    });
  }
  const history = [{
    name: 'index.html', etag: 'first', version: '2026-11-30T12:00:00.000Z',
    modifiedAt: '2026-11-30T12:00:00.000Z', metadata: { current: first, action: 'promote' },
  }];
  return {
    first, next, altered,
    store: {
      origin: new URL('https://preview.example/'),
      async *list(prefix, versions) {
        if (versions) yield* history;
        else for (const { object } of pages.values()) {
          if (object.name.startsWith(prefix)) yield object;
        }
      },
      async info(path) { return path === 'index.html' ? history.at(-1) : pages.get(path)?.object ?? null; },
      async page(path, etag) {
        assert.equal(pages.get(path).object.etag, etag);
        return pages.get(path).body;
      },
      async writePointer(page, metadata, etag) {
        assert.equal(etag, history.at(-1).etag);
        assert.match(page, new RegExp('/preview/' + metadata.current + '/index.html'));
        const at = new Date(Date.UTC(2026, 10, 30, 12, 0, history.length)).toISOString();
        history.push({ name: 'index.html', etag: at, version: at, modifiedAt: at, metadata });
      },
    },
  };
}

test('OIDC enforces catalogue and publishing grants, validates releases and keeps history', async t => {
  const sharedCatalogue = ['CATALOGUE_UPSTREAM', 'CATALOGUE_UPSTREAM_TOKEN']
    .map(name => [name, process.env[name]]);
  for (const [name] of sharedCatalogue) delete process.env[name];
  t.after(() => {
    for (const [name, value] of sharedCatalogue) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const reference = referenceFixture();
  const provider = await startProvider();
  t.after(() => provider.close());
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  const additionalOrigin = 'http://localhost:' + port;
  const admin = database.createPool();
  const schema = 'identity_test_' + randomBytes(8).toString('hex');
  t.after(async () => {
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
  });
  await admin.query('CREATE SCHEMA ' + schema);
  Object.assign(process.env, {
    AUTH_MODE: 'oidc',
    OIDC_ISSUER: provider.issuer,
    OIDC_CLIENT_ID: clientId,
    OIDC_ROLES_CLAIM: 'roles',
    OIDC_CLIENT_SECRET: randomBytes(32).toString('hex'),
    SESSION_SECRET: randomBytes(32).toString('hex'),
    HUB_ORIGIN: origin,
    HUB_ADDITIONAL_ORIGINS: additionalOrigin,
    PGOPTIONS: '-c search_path=' + schema,
  });

  const pool = database.createPool();
  try {
    await migration.migrate(pool);
    await migration.seed(pool);
  } finally {
    await pool.end();
  }
  const app = await api.createApp(reference.store);
  t.after(() => app.close());
  await app.listen(port, '127.0.0.1');
  const base = origin + '/api/v1';
  const item = { id: 'oidc-test', name: 'OIDC test', kind: 'page', backend: false };

  function request(path, options = {}) {
    return fetch(base + path, { redirect: 'manual', ...options });
  }
  function cookieOf(response) {
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    return cookie.split(';')[0];
  }
  async function signIn(role, mutateCallback = () => {}, view = '', requestOrigin = origin) {
    const requestHost = new URL(requestOrigin).host;
    const login = await request('/auth/login' + view, {
      headers: requestOrigin === origin ? {} : {
        'x-forwarded-host': requestHost, 'x-forwarded-proto': 'http',
      },
    });
    assert.equal(login.status, 302);
    const pendingCookie = cookieOf(login);
    const authorizationUrl = new URL(login.headers.get('location'));
    assert.equal(authorizationUrl.searchParams.get('code_challenge_method'), 'S256');
    authorizationUrl.searchParams.set('fixture_role', role);
    const authorization = await fetch(authorizationUrl, { redirect: 'manual' });
    const callback = new URL(authorization.headers.get('location'));
    const callbackOrigin = callback.origin;
    assert.equal(callbackOrigin, requestOrigin);
    mutateCallback(callback);
    callback.hostname = '127.0.0.1';
    const response = await fetch(callback, {
      redirect: 'manual',
      headers: {
        cookie: pendingCookie,
        'x-forwarded-host': requestHost,
        'x-forwarded-proto': 'http',
      },
    });
    return { response, pendingCookie };
  }
  function register(cookie, requestOrigin = origin, forwarded = {}) {
    return request('/apps', {
      method: 'POST',
      headers: { cookie, origin: requestOrigin, 'content-type': 'application/json', ...forwarded },
      body: JSON.stringify(item),
    });
  }

  const anonymous = { mode: 'oidc', environment: 'local', signedIn: false, permissions: [] };
  assert.deepEqual(await (await request('/auth/session')).json(), anonymous);
  assert.equal((await request('/health')).status, 200);
  assert.equal((await request('/apps')).status, 401);
  assert.equal((await register('')).status, 401);
  assert.equal((await request('/auth/callback')).status, 401);
  assert.equal((await request('/releases')).status, 401);
  assert.equal((await request('/operations')).status, 401);

  for (const role of ['bad-signature', 'wrong-issuer', 'wrong-audience', 'wrong-nonce', 'expired']) {
    assert.equal((await signIn(role)).response.status, 401, role);
  }
  const badState = await signIn('reader', url => url.searchParams.set('state', 'invalid-state'));
  assert.equal(badState.response.status, 401);

  const noRole = await signIn('no-role');
  assert.equal(noRole.response.status, 302);
  const noRoleCookie = cookieOf(noRole.response);
  assert.equal((await request('/apps', { headers: { cookie: noRoleCookie } })).status, 403);
  assert.equal((await register(noRoleCookie)).status, 403);
  assert.equal((await request('/operations', { headers: { cookie: noRoleCookie } })).status, 403);

  const reader = await signIn('reader', undefined, '?view=progress');
  assert.equal(reader.response.status, 302);
  assert.equal(reader.response.headers.get('location'), '/progress');
  const readerCookie = cookieOf(reader.response);
  assert.notEqual(readerCookie, reader.pendingCookie);
  assert.equal((await request('/apps', { headers: { cookie: reader.pendingCookie } })).status, 401);
  assert.deepEqual(await (await request('/auth/session', { headers: { cookie: readerCookie } })).json(), {
    mode: 'oidc', environment: 'local', signedIn: true, permissions: ['catalogue:read'], displayName: 'Morgan Lee',
  });
  assert.equal((await request('/apps', { headers: { cookie: readerCookie } })).status, 200);
  assert.equal((await register(readerCookie)).status, 403);

  const testing = await signIn('reader', undefined, '?view=testing');
  assert.equal(testing.response.status, 302);
  assert.equal(testing.response.headers.get('location'), '/testing');

  const operations = await signIn('reader', undefined, '?view=operations');
  assert.equal(operations.response.headers.get('location'), '/operations');
  const authorizedOperations = await request('/operations', { headers: { cookie: cookieOf(operations.response) } });
  assert.equal(authorizedOperations.status, 200);
  assert.deepEqual((await authorizedOperations.json()).releaseStorage, {
    status: 'healthy',
    live: { commit: reference.first, at: '2026-11-30T12:00:00.000Z' },
  });

  const architecture = await signIn('reader', undefined, '?view=architecture');
  assert.equal(architecture.response.status, 302);
  assert.equal(architecture.response.headers.get('location'), '/architecture');

  const appReturn = await signIn('reader', undefined, '?returnTo=%2Fdatabricks%3Ftab%3Dtables%23details');
  assert.equal(appReturn.response.status, 302);
  assert.equal(appReturn.response.headers.get('location'), '/databricks?tab=tables#details');
  for (const invalid of ['//evil.example', '/\\evil.example', '/api/v1/auth/logout']) {
    assert.equal((await request('/auth/login?returnTo=' + encodeURIComponent(invalid))).status, 400);
  }

  const unknownView = await signIn('reader', undefined, '?view=https://wrong.example');
  assert.equal(unknownView.response.status, 302);
  assert.equal(unknownView.response.headers.get('location'), '/catalogue');

  const registrar = await signIn('registrar');
  assert.equal(registrar.response.status, 302);
  const registrarCookie = cookieOf(registrar.response);
  assert.equal((await register(registrarCookie, 'https://wrong.example')).status, 403);
  assert.equal((await register(registrarCookie)).status, 201);

  const hostChanged = await signIn('registrar', undefined, '', additionalOrigin);
  const additionalCookie = cookieOf(hostChanged.response);
  const additionalHeaders = {
    cookie: additionalCookie,
    origin: additionalOrigin,
    'x-forwarded-host': new URL(additionalOrigin).host,
    'x-forwarded-proto': 'http',
  };
  assert.equal((await request('/apps', { headers: additionalHeaders })).status, 200);
  assert.equal((await register(additionalCookie, origin, {
    'x-forwarded-host': new URL(additionalOrigin).host, 'x-forwarded-proto': 'http',
  })).status, 403);
  assert.equal((await register(additionalCookie, additionalOrigin, {
    'x-forwarded-host': new URL(additionalOrigin).host, 'x-forwarded-proto': 'http',
  })).status, 409);
  assert.deepEqual(await (await request('/auth/session', {
    headers: { cookie: additionalCookie, 'x-forwarded-host': new URL(origin).host, 'x-forwarded-proto': 'http' },
  })).json(), anonymous);
  assert.equal((await request('/apps', {
    headers: { cookie: additionalCookie, 'x-forwarded-host': 'wrong.example', 'x-forwarded-proto': 'http' },
  })).status, 403);

  function move(cookie, action, commit, expectedCurrent, requestOrigin = origin) {
    return request('/releases/' + action, {
      method: 'POST',
      headers: { cookie, origin: requestOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({ commit, expectedCurrent }),
    });
  }
  assert.equal((await request('/releases', { headers: { cookie: noRoleCookie } })).status, 403);
  assert.equal((await request('/releases', { headers: { cookie: readerCookie } })).status, 200);
  assert.equal((await move(readerCookie, 'promote', reference.next, reference.first)).status, 403);
  assert.equal((await move(registrarCookie, 'promote', reference.next, reference.first)).status, 403);

  const publisher = await signIn('publisher', undefined, '?view=releases');
  assert.equal(publisher.response.headers.get('location'), '/releases');
  const publisherCookie = cookieOf(publisher.response);
  assert.equal((await register(publisherCookie)).status, 403);
  assert.equal((await move(publisherCookie, 'promote', reference.next, reference.first, 'https://wrong.example')).status, 403);
  assert.equal((await move(publisherCookie, 'promote', '../bad', reference.first)).status, 400);
  assert.equal((await move(publisherCookie, 'promote', reference.altered, reference.first)).status, 409);
  assert.equal((await move(publisherCookie, 'promote', reference.next, reference.first)).status, 201);
  assert.equal((await move(publisherCookie, 'rollback', reference.first, reference.first)).status, 409);
  assert.equal((await move(publisherCookie, 'rollback', reference.first, reference.next)).status, 201);
  const published = await (await request('/releases', { headers: { cookie: publisherCookie } })).json();
  assert.deepEqual(published.pointer, { current: reference.first, previous: reference.next });
  assert.deepEqual(published.history.map(event => event.action), ['rollback', 'promote', 'promote']);

  const rejectLogout = await request('/auth/logout', {
    method: 'POST', headers: { origin: 'https://wrong.example', cookie: registrarCookie },
  });
  assert.equal(rejectLogout.status, 403);
  const logout = await request('/auth/logout', {
    method: 'POST', headers: { origin, cookie: registrarCookie },
  });
  assert.equal(logout.status, 204);
  assert.deepEqual(await (await request('/auth/session', { headers: { cookie: registrarCookie } })).json(), anonymous);
  assert.equal((await request('/apps', { headers: { cookie: registrarCookie } })).status, 401);
});
