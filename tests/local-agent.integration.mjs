import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import api from '../apps/control-api/dist/main.js';

test('local agent enrols, requires consent, verifies signed jobs and revokes', async t => {
  process.env.AUTH_MODE = 'local';
  const admin = database.createPool();
  t.after(() => admin.end());
  const schema = 'agent_test_' + randomBytes(8).toString('hex');
  await admin.query('CREATE SCHEMA ' + schema);
  const previousOptions = process.env.PGOPTIONS;
  process.env.PGOPTIONS = '-c search_path=' + schema;
  t.after(() => {
    if (previousOptions === undefined) delete process.env.PGOPTIONS;
    else process.env.PGOPTIONS = previousOptions;
  });

  const pool = database.createPool();
  await migration.migrate(pool);
  await pool.end();

  const pair = generateKeyPairSync('ed25519');
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const app = await api.createApp();
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const base = (await app.getUrl()) + '/api/v1';

  const enrolled = await fetch(base + '/agents/enrollments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Developer laptop', publicKey }),
  });
  assert.equal(enrolled.status, 201);
  const device = await enrolled.json();
  assert.equal(device.status, 'pending');
  assert.match(device.credential, /^[A-Za-z0-9_-]{43}$/);

  const activated = await fetch(base + `/agents/${device.id}/activate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credential: device.credential }),
  });
  assert.equal(activated.status, 201);
  assert.equal((await activated.json()).status, 'active');

  const consent = await fetch(base + `/agents/${device.id}/consent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      credential: device.credential,
      taskType: 'reference-release.verify',
      granted: true,
    }),
  });
  assert.equal(consent.status, 201);

  const submitted = await fetch(base + `/agents/${device.id}/jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      taskType: 'reference-release.verify',
      taskVersion: 1,
      input: {
        previewUrl: 'https://example.test/preview/index.html',
        expectedSha256: 'a'.repeat(64),
      },
    }),
  });
  assert.equal(submitted.status, 201);
  const job = await submitted.json();
  assert.equal(job.status, 'queued');

  const polled = await fetch(base + `/agents/${device.id}/poll`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credential: device.credential }),
  });
  assert.equal(polled.status, 201);
  const envelope = await polled.json();
  assert.equal(envelope.id, job.id);

  const signing = await (await fetch(base + '/agents/signing-key')).json();
  assert.equal(
    verify(null, Buffer.from(envelope.payload), signing.publicKey, Buffer.from(envelope.signature, 'base64url')),
    true,
  );

  const completed = await fetch(base + `/agents/jobs/${job.id}/complete`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      credential: device.credential,
      status: 'succeeded',
      result: { sha256: 'a'.repeat(64), match: true },
    }),
  });
  assert.equal(completed.status, 201);
  assert.equal((await completed.json()).status, 'succeeded');

  const revoked = await fetch(base + `/agents/${device.id}`, { method: 'DELETE' });
  assert.equal(revoked.status, 200);
  assert.equal((await revoked.json()).status, 'revoked');

  const deniedPoll = await fetch(base + `/agents/${device.id}/poll`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credential: device.credential }),
  });
  assert.equal(deniedPoll.status, 400);
});
