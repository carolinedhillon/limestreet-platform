import assert from 'node:assert/strict';
import test from 'node:test';
import operations from '../apps/control-api/dist/premium-operations.js';

const config = { origin: 'https://example.test', token: 'test-token', warehouseId: 'warehouse', catalog: 'workspace' };

function mockQuery(t, response) {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let statement;
  globalThis.fetch = async (_url, options) => {
    statement = JSON.parse(options.body).statement;
    return Response.json({ status: { state: 'SUCCEEDED' }, ...response });
  };
  return () => statement;
}

test('batch evidence keeps received, current silver and rejects distinct and bounded', async t => {
  const rows = Array.from({ length: 101 }, (_, i) => [`batch-${i}`, 'provider', '10', '2026-01-01', '8', '1']);
  const statement = mockQuery(t, { result: { data_array: rows } });
  const result = await operations.getPremiumBatches(config);
  assert.deepEqual(result.batches[0], {
    batchId: 'batch-0', providerId: 'provider', received: 10, lastArrival: '2026-01-01', currentSilver: 8, rejected: 1,
  });
  assert.equal(result.batches.length, 100);
  assert.equal(result.more, true);
  assert.match(statement(), /ls_life_dlt_bronze/);
  assert.match(statement(), /ls_life_dlt_silver/);
  assert.doesNotMatch(statement(), /\b(?:INSERT|UPDATE|DELETE|MERGE|CREATE)\b/i);
});

test('quality and arrivals report observed evidence without inferred SLA or pass rate', async t => {
  let rows = [['invalid_amount', '3', '2026-01-01']];
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => Response.json({ status: { state: 'SUCCEEDED' }, result: { data_array: rows } });
  assert.deepEqual(await operations.getPremiumQuality(config), {
    rules: [{ rule: 'invalid_amount', failures: 3, lastSeen: '2026-01-01' }], more: false, days: 30,
  });
  rows = [[null, '5', '0', null]];
  assert.deepEqual(await operations.getPremiumArrivals(config), {
    providers: [{ providerId: null, received: 5, batches: 0, lastArrival: null }], more: false,
  });
});

test('incomplete and malformed results fail rather than appearing empty or successful', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let result = { manifest: { total_row_count: 2 }, result: { data_array: [['rule', '1', null]] } };
  globalThis.fetch = async () => Response.json({ status: { state: 'SUCCEEDED' }, ...result });
  await assert.rejects(() => operations.getPremiumQuality(config), /incomplete/);
  result = { result: { data_array: [['provider', '-1', '0', null]] } };
  await assert.rejects(() => operations.getPremiumArrivals(config), /invalid/);
  result = {};
  await assert.rejects(() => operations.getPremiumBatches(config), /incomplete/);
});
