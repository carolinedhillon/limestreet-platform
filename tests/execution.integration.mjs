import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import api from '../apps/control-api/dist/main.js';

test('PostgreSQL execution queue leases, completes and audits typed tasks', async t => {
  process.env.AUTH_MODE = 'local';
  const admin = database.createPool();
  t.after(() => admin.end());
  const schema = 'execution_test_' + randomBytes(8).toString('hex');
  await admin.query('CREATE SCHEMA ' + schema);
  const previousOptions = process.env.PGOPTIONS;
  process.env.PGOPTIONS = '-c search_path=' + schema;
  t.after(() => {
    if (previousOptions === undefined) delete process.env.PGOPTIONS;
    else process.env.PGOPTIONS = previousOptions;
  });

  const pool = database.createPool();
  await migration.migrate(pool);
  await migration.seed(pool);
  await pool.end();

  const app = await api.createApp();
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const base = (await app.getUrl()) + '/api/v1';

  const submitted = await fetch(base + '/execution/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      applicationId: 'discussion-studio',
      type: 'reference-release.verify',
      version: 1,
      input: {
        previewUrl: 'https://example.test/preview/index.html',
        expectedSha256: 'a'.repeat(64),
      },
    }),
  });
  assert.equal(submitted.status, 201);
  const task = await submitted.json();
  assert.equal(task.status, 'queued');

  const leased = await fetch(base + '/execution/lease', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ workerId: 'test-worker-1' }),
  });
  assert.equal(leased.status, 201);
  const leasedTask = await leased.json();
  assert.equal(leasedTask.id, task.id);
  assert.equal(leasedTask.status, 'leased');
  assert.equal(leasedTask.workerId, 'test-worker-1');

  const completed = await fetch(base + `/execution/tasks/${task.id}/complete`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      workerId: 'test-worker-1',
      status: 'succeeded',
      result: { sha256: 'a'.repeat(64), match: true, bytes: 128 },
    }),
  });
  assert.equal(completed.status, 201);
  assert.equal((await completed.json()).status, 'succeeded');

  const audit = await fetch(base + `/execution/tasks/${task.id}/audit`);
  assert.equal(audit.status, 200);
  assert.deepEqual((await audit.json()).map(event => event.action), ['submitted', 'leased', 'succeeded']);
});
