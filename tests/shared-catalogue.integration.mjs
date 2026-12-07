import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import api from '../apps/control-api/dist/main.js';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import { clientId, startProvider } from './fixtures/identity-provider.mjs';

const keys = ['AUTH_MODE', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'SESSION_SECRET', 'HUB_ORIGIN',
  'PGOPTIONS', 'CATALOGUE_API_TOKEN', 'CATALOGUE_UPSTREAM', 'CATALOGUE_UPSTREAM_TOKEN'];

test('a local API shares the deployed catalogue through a catalogue token', async t => {
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const provider = await startProvider();
  t.after(() => provider.close());
  const admin = database.createPool();
  const schema = 'shared_catalogue_' + randomBytes(8).toString('hex');
  t.after(async () => {
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
  });
  await admin.query('CREATE SCHEMA ' + schema);
  const token = randomBytes(32).toString('hex');
  Object.assign(process.env, {
    AUTH_MODE: 'oidc', OIDC_ISSUER: provider.issuer, OIDC_CLIENT_ID: clientId,
    OIDC_CLIENT_SECRET: randomBytes(32).toString('hex'), SESSION_SECRET: randomBytes(32).toString('hex'),
    HUB_ORIGIN: 'http://127.0.0.1:9', PGOPTIONS: '-c search_path=' + schema, CATALOGUE_API_TOKEN: token,
  });
  const pool = database.createPool();
  try {
    await migration.migrate(pool);
  } finally {
    await pool.end();
  }

  const deployed = await api.createApp();
  let deployedOpen = true;
  t.after(() => deployedOpen && deployed.close());
  await deployed.listen(0, '127.0.0.1');
  const deployedUrl = await deployed.getUrl();
  const remote = (path, init = {}) => fetch(deployedUrl + '/api/v1' + path, init);
  const bearer = value => ({ authorization: 'Bearer ' + value });

  assert.equal((await remote('/apps')).status, 401);
  assert.equal((await remote('/apps', { headers: bearer('wrong') })).status, 401);
  assert.equal((await remote('/releases', { headers: bearer(token) })).status, 401);
  assert.deepEqual(await (await remote('/apps', { headers: bearer(token) })).json(), []);

  delete process.env.CATALOGUE_API_TOKEN;
  Object.assign(process.env, { AUTH_MODE: 'local', CATALOGUE_UPSTREAM: deployedUrl.replace('[::1]', '127.0.0.1'), CATALOGUE_UPSTREAM_TOKEN: token });
  const local = await api.createApp();
  t.after(() => local.close());
  await local.listen(0, '127.0.0.1');
  const localBase = (await local.getUrl()) + '/api/v1';
  const register = body => fetch(localBase + '/apps', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  const record = { id: 'programme-portal', name: 'Programme Cockpit', kind: 'application', backend: true };
  const created = await register(record);
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), record);
  assert.equal((await register(record)).status, 409);
  assert.equal((await register({ id: 'Bad' })).status, 400);
  assert.deepEqual(await (await remote('/apps', { headers: bearer(token) })).json(), [record]);
  assert.deepEqual(await (await fetch(localBase + '/apps')).json(), [record]);
  assert.equal((await (await fetch(localBase + '/operations')).json()).registry, 'healthy');
  assert.equal((await remote('/apps/' + record.id, { method: 'DELETE' })).status, 401);
  assert.equal((await fetch(localBase + '/apps/' + record.id, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(localBase + '/apps/' + record.id, { method: 'DELETE' })).status, 404);
  assert.deepEqual(await (await remote('/apps', { headers: bearer(token) })).json(), []);

  await deployed.close();
  deployedOpen = false;
  assert.equal((await fetch(localBase + '/apps')).status, 502);
  assert.equal((await (await fetch(localBase + '/operations')).json()).registry, 'unavailable');
});
