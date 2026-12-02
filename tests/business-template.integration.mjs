import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { createBusinessAppFixture } from './fixtures/business-app.mjs';
import { clientId, startProvider } from './fixtures/identity-provider.mjs';

test('generated Business app persists notes and enforces OIDC application roles', async t => {
  const { origin, migrate, start, stop, close } = await createBusinessAppFixture({ legacy: true });
  try {
    const post = (body, requestOrigin = origin, cookie) => fetch(origin + '/api/notes', {
      method: 'POST', headers: { origin: requestOrigin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ body }),
    });
    await assert.rejects(start({ NODE_ENV: 'production' }), /exited during startup/);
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
      migrate();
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
    await close();
  }
});
