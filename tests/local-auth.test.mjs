import assert from 'node:assert/strict';
import test from 'node:test';
import api from '../apps/control-api/dist/main.js';

test('local sign-out and sign-in preserve app return paths', async t => {
  const previous = process.env.AUTH_MODE;
  process.env.AUTH_MODE = 'local';
  t.after(() => {
    if (previous === undefined) delete process.env.AUTH_MODE;
    else process.env.AUTH_MODE = previous;
  });
  const app = await api.createApp();
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  const request = (path, options = {}) => fetch(origin + path, { redirect: 'manual', ...options });

  assert.equal((await (await request('/api/v1/auth/session')).json()).signedIn, true);
  assert.equal((await request('/api/v1/auth/logout', {
    method: 'POST', headers: { origin: 'https://wrong.example' },
  })).status, 403);
  const logout = await request('/api/v1/auth/logout', { method: 'POST', headers: { origin } });
  assert.equal(logout.status, 204);
  const cookie = logout.headers.get('set-cookie').split(';')[0];
  const signedOut = await (await request('/api/v1/auth/session', { headers: { cookie } })).json();
  assert.equal(signedOut.signedIn, false);
  assert.deepEqual(signedOut.permissions, []);
  for (const path of ['/api/v1/business/schema', '/api/v1/business/databricks/cost', '/api/v1/business/databricks/performance',
    '/api/v1/business/premium/batches', '/api/v1/business/premium/quality', '/api/v1/business/premium/arrivals',
    '/api/v1/business/premium/runs/latest']) {
    assert.equal((await request(path, { headers: { cookie } })).status, 401);
  }
  assert.equal((await request('/api/v1/business/premium/runs', {
    method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ count: 1 }),
  })).status, 401);
  assert.equal((await (await request('/api/v1/auth/session')).json()).signedIn, true);

  for (const path of ['/', '/databricks?tab=tables#details', '/other-app/workspace']) {
    const login = await request('/api/v1/auth/login?returnTo=' + encodeURIComponent(path), { headers: { cookie } });
    assert.equal(login.status, 302);
    assert.equal(login.headers.get('location'), path);
    assert.match(login.headers.get('set-cookie'), /ls_session=;/);
  }
  for (const path of ['//evil.example', '/\\evil.example', '/api/v1/auth/logout']) {
    assert.equal((await request('/api/v1/auth/login?returnTo=' + encodeURIComponent(path))).status, 400);
  }
  assert.equal((await request('/api/v1/auth/login?view=progress')).headers.get('location'), '/progress');
});
