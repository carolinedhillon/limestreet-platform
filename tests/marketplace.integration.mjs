import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import api from '../apps/control-api/dist/main.js';

test('marketplace seeds approvals, grants installs and revokes artifacts', async t => {
  process.env.AUTH_MODE = 'local';
  const admin = database.createPool();
  t.after(() => admin.end());
  const schema = 'marketplace_test_' + randomBytes(8).toString('hex');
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

  const listed = await fetch(base + '/marketplace/artifacts');
  assert.equal(listed.status, 200);
  const seeded = await listed.json();
  assert.equal(seeded.some(item => item.id === 'limestreet-ux' && item.status === 'approved'), true);

  const deniedInstall = await fetch(
    base + '/marketplace/artifacts/limestreet-ux/install/discussion-studio',
    { method: 'POST' },
  );
  assert.equal(deniedInstall.status, 403);

  const grant = await fetch(
    base + '/marketplace/artifacts/limestreet-ux/grants/discussion-studio',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ granted: true }),
    },
  );
  assert.equal(grant.status, 201);

  const installed = await fetch(
    base + '/marketplace/artifacts/limestreet-ux/install/discussion-studio',
    { method: 'POST' },
  );
  assert.equal(installed.status, 201);
  assert.equal((await installed.json()).artifactId, 'limestreet-ux');

  const revoked = await fetch(base + '/marketplace/artifacts/limestreet-ux/revoke', { method: 'POST' });
  assert.equal(revoked.status, 201);

  const deniedAfterRevoke = await fetch(
    base + '/marketplace/artifacts/limestreet-ux/install/discussion-studio',
    { method: 'POST' },
  );
  assert.equal(deniedAfterRevoke.status, 403);
});
