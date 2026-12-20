import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import database from '../apps/control-api/dist/database.js';
import runsModule from '../apps/control-api/dist/premium-runs.js';

const config = { origin: 'https://example.test', token: 'test-token', warehouseId: 'warehouse', catalog: 'workspace' };
const actor = { subject: 'test-user', name: 'Test user' };
const pipeline = '8d1d8373-a085-4f80-af3e-7222d8f1d626';
const update = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('synthetic runs persist progress, prevent overlap and require review after an uncertain write', async t => {
  const admin = database.createPool();
  const databaseName = `premium_run_test_${randomBytes(8).toString('hex')}`;
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const service = new runsModule.PremiumRuns();
  if (service.pool.options.connectionString) {
    const url = new URL(service.pool.options.connectionString);
    url.pathname = `/${databaseName}`;
    service.pool.options.connectionString = url.href;
  } else {
    service.pool.options.database = databaseName;
  }
  const previousEnabled = process.env.FDP_SYNTHETIC_RUNS_ENABLED;
  const originalFetch = globalThis.fetch;
  delete process.env.FDP_SYNTHETIC_RUNS_ENABLED;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    if (previousEnabled === undefined) delete process.env.FDP_SYNTHETIC_RUNS_ENABLED;
    else process.env.FDP_SYNTHETIC_RUNS_ENABLED = previousEnabled;
    await service.onModuleDestroy();
    await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
  });
  const migration = await readFile(new URL('../apps/control-api/migrations/016_premium_runs.sql', import.meta.url), 'utf8');
  await service.pool.query(migration);
  assert.deepEqual(await service.latest(), { enabled: false, run: null });
  await assert.rejects(() => service.start({ count: 2 }, actor, config), /not enabled/);
  process.env.FDP_SYNTHETIC_RUNS_ENABLED = 'true';
  await assert.rejects(() => service.start({ count: 0 }, actor, config), /whole number/);
  await assert.rejects(() => service.start({ count: 2 }, actor, config), /Confirm/);

  let releaseUpload;
  let uploadEntered;
  const uploadGate = new Promise(resolve => { releaseUpload = resolve; });
  const uploadStarted = new Promise(resolve => { uploadEntered = resolve; });
  let failStart = false;
  const requests = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    requests.push({ path: url.pathname, method: options.method, body: options.body });
    if (url.pathname === '/api/2.0/pipelines') return Response.json({ statuses: [{ name: 'ls-life-medallion', pipeline_id: pipeline }] });
    if (url.pathname === `/api/2.0/pipelines/${pipeline}`) {
      return Response.json({ spec: { continuous: false, configuration: { 'ls_life.landing_path': '/Volumes/workspace/ls_life_landing/provider_files' } } });
    }
    if (url.pathname.startsWith('/api/2.0/fs/files/')) {
      assert.equal(url.searchParams.get('overwrite'), 'false');
      uploadEntered();
      await uploadGate;
      return new Response(null, { status: 204 });
    }
    if (url.pathname === `/api/2.0/pipelines/${pipeline}/updates` && options.method === 'POST') {
      if (failStart) throw new Error('simulated network error');
      return Response.json({ update_id: update });
    }
    if (url.pathname === `/api/2.0/pipelines/${pipeline}/updates/${update}`) return Response.json({ update: { state: 'COMPLETED' } });
    if (url.pathname === '/api/2.0/sql/statements') {
      return Response.json({ status: { state: 'SUCCEEDED' }, result: { data_array: [['2', '2', '0']] } });
    }
    throw new Error(`Unexpected request: ${url.pathname}`);
  };
  const first = await service.start({ count: 2, confirmed: true }, actor, config);
  await uploadStarted;
  await assert.rejects(() => service.start({ count: 2, confirmed: true }, actor, config), /active/);
  releaseUpload();
  async function waitForStatus(expected) {
    for (let i = 0; i < 100; i++) {
      const state = await service.latest();
      if (state.run?.status === expected) return state.run;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail(`Run did not reach ${expected}`);
  }
  const completed = await waitForStatus('completed');
  assert.equal(completed.batchId, first.batchId);
  assert.equal(completed.received, 2);
  assert.equal(completed.validated, 2);
  assert.equal(completed.rejected, 0);
  assert.ok(completed.events.some(event => event.message.includes('Gold refresh is workspace-wide')));
  const file = requests.find(request => request.method === 'PUT');
  assert.equal(file.body.trim().split('\n').length, 3);
  assert.match(file.body, /EXAMPLE-PROVIDER/);
  const started = requests.find(request => request.path.endsWith('/updates') && request.method === 'POST');
  assert.equal(JSON.parse(started.body).full_refresh, false);

  failStart = true;
  await service.start({ count: 2, confirmed: true }, actor, config);
  const uncertain = await waitForStatus('uncertain');
  await assert.rejects(() => service.start({ count: 2, confirmed: true }, actor, config), /needs review/);
  await assert.rejects(() => service.acknowledge(uncertain.id, {}, actor), /Confirm/);
  assert.equal((await service.acknowledge(uncertain.id, { confirmed: true }, actor)).status, 'acknowledged');
  const review = await service.pool.query('SELECT reviewed_by_subject FROM premium_runs WHERE id = $1', [uncertain.id]);
  assert.equal(review.rows[0].reviewed_by_subject, actor.subject);
});
