import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import migration from '../apps/control-api/dist/migrate.js';
import api from '../apps/control-api/dist/main.js';

test('AI gateway enforces budgets, tool grants and evaluation records', async t => {
  process.env.AUTH_MODE = 'local';
  const admin = database.createPool();
  t.after(() => admin.end());
  const schema = 'ai_test_' + randomBytes(8).toString('hex');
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

  const budget = await fetch(base + '/ai/budgets/discussion-studio', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ maxRequests: 1, maxInputTokens: 100, maxOutputTokens: 100 }),
  });
  assert.equal(budget.status, 201);

  const deniedTool = await fetch(base + '/ai/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      applicationId: 'discussion-studio',
      modelId: 'deterministic-evaluation',
      prompt: 'Check the release.',
      tools: ['reference.verify'],
    }),
  });
  assert.equal(deniedTool.status, 403);

  const allowed = await fetch(base + '/ai/tools/discussion-studio/reference.verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ allowed: true }),
  });
  assert.equal(allowed.status, 201);

  const invoked = await fetch(base + '/ai/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      applicationId: 'discussion-studio',
      modelId: 'deterministic-evaluation',
      prompt: 'Check the release.',
      tools: ['reference.verify'],
    }),
  });
  assert.equal(invoked.status, 201);

  const exhausted = await fetch(base + '/ai/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      applicationId: 'discussion-studio',
      modelId: 'deterministic-evaluation',
      prompt: 'Check again.',
      tools: ['reference.verify'],
    }),
  });
  assert.equal(exhausted.status, 403);

  const evaluation = await fetch(base + '/ai/evaluate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      applicationId: 'discussion-studio',
      modelId: 'deterministic-evaluation',
      name: 'Release digest',
      prompt: 'Compare the preview SHA-256.',
      expected: 'Deterministic local evaluation',
    }),
  });
  assert.equal(evaluation.status, 201);
  assert.equal((await evaluation.json()).status, 'passed');

  const records = await fetch(base + '/ai/evaluations/discussion-studio');
  assert.equal(records.status, 200);
  assert.equal((await records.json()).length, 1);
});
