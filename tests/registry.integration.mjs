import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import api from '../apps/control-api/dist/main.js';

test('PostgreSQL registry serves seeded records, handles conflicts and persists across API restarts', async t => {
  process.env.AUTH_MODE = 'local';
  const admin = database.createPool();
  t.after(() => admin.end());
  const schema = 'registry_test_' + randomBytes(8).toString('hex');
  await admin.query('CREATE SCHEMA ' + schema);
  const previousOptions = process.env.PGOPTIONS;
  process.env.PGOPTIONS = '-c search_path=' + schema;
  const pool = database.createPool();
  let app;
  try {
    await Promise.all([migration.migrate(pool), migration.migrate(pool)]);
    await migration.seed(pool);
    await migration.seed(pool);

    async function startApi() {
      app = await api.createApp();
      await app.listen(0, '127.0.0.1');
      return (await app.getUrl()) + '/api/v1';
    }

    let base = await startApi();
    assert.equal((await fetch(base + '/health')).status, 200);
    let response = await fetch(base + '/apps');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), [
      { id: 'discussion-studio', name: 'Discussion Studio', kind: 'page', backend: false },
    ]);

    function register(body) {
      return fetch(base + '/apps', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    assert.equal((await register({ id: 'Bad' })).status, 400);
    assert.equal((await register({ id: 'bad-url', name: 'Bad URL', backend: false, repositoryUrl: 'http://example.test/app' })).status, 400);
    const record = {
      id: 'test-app', name: 'Registry test', kind: 'application', backend: true, repositoryUrl: 'https://github.com/example/test-app',
    };
    const results = await Promise.all([register(record), register(record)]);
    assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
    assert.deepEqual(await results.find(result => result.status === 201).json(), record);

    await app.close();
    app = undefined;
    base = await startApi();
    response = await fetch(base + '/apps');
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).find(row => row.id === record.id), record);

    const remove = id => fetch(base + '/apps/' + id, { method: 'DELETE' });
    assert.equal((await remove('Bad_ID')).status, 400);
    assert.equal((await remove('missing-app')).status, 404);
    assert.equal((await remove(record.id)).status, 204);
    assert.equal((await remove(record.id)).status, 404);
    assert.equal((await (await fetch(base + '/apps')).json()).some(row => row.id === record.id), false);

    const operations = await fetch(base + '/operations');
    assert.equal(operations.status, 200);
    assert.equal(operations.headers.get('cache-control'), 'no-store');
    const healthy = await operations.json();
    assert.equal(healthy.registry, 'healthy');
    assert.equal(healthy.authMode, 'local');
    assert.deepEqual(healthy.releaseStorage, { status: 'disabled', live: null });
    assert.ok(Number.isFinite(Date.parse(healthy.checkedAt)));
    assert.ok(Number.isFinite(Date.parse(healthy.deployment.startedAt)));

    await pool.query('ALTER TABLE applications RENAME TO offline_applications');
    const degraded = await fetch(base + '/operations');
    assert.equal(degraded.status, 200);
    assert.equal((await degraded.json()).registry, 'unavailable');
    assert.equal((await fetch(base + '/health')).status, 200);
    await pool.query('ALTER TABLE offline_applications RENAME TO applications');
    assert.equal((await (await fetch(base + '/operations')).json()).registry, 'healthy');
  } finally {
    if (app) await app.close();
    await pool.end();
    if (previousOptions === undefined) delete process.env.PGOPTIONS;
    else process.env.PGOPTIONS = previousOptions;
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
  }
});
