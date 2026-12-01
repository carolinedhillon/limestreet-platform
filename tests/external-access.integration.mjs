import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import api from '../apps/control-api/dist/main.js';

test('external guest invite redeems once, expires and revokes sessions', async t => {
  process.env.AUTH_MODE = 'local';
  const admin = database.createPool();
  t.after(() => admin.end());
  const schema = 'external_test_' + randomBytes(8).toString('hex');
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

  const invite = await fetch(base + '/external/guests', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      applicationId: 'discussion-studio',
      label: 'External reviewer',
      scopes: ['catalogue:read', 'release:read'],
    }),
  });
  assert.equal(invite.status, 201);
  const invitation = await invite.json();
  assert.match(invitation.token, /^[A-Za-z0-9_-]{43}$/);

  const redeemed = await fetch(base + '/external/redeem', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: invitation.token }),
  });
  assert.equal(redeemed.status, 201);
  const session = await redeemed.json();
  assert.equal(session.applicationId, 'discussion-studio');

  const replay = await fetch(base + '/external/redeem', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: invitation.token }),
  });
  assert.equal(replay.status, 403);

  const status = await fetch(base + '/external/status', {
    headers: { authorization: `Bearer ${session.sessionToken}` },
  });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).guestId, invitation.id);

  const revoked = await fetch(base + `/external/guests/${invitation.id}/revoke`, { method: 'POST' });
  assert.equal(revoked.status, 201);

  const denied = await fetch(base + '/external/status', {
    headers: { authorization: `Bearer ${session.sessionToken}` },
  });
  assert.equal(denied.status, 403);
});
