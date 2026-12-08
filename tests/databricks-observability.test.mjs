import assert from 'node:assert/strict';
import test from 'node:test';
import observability from '../apps/control-api/dist/databricks-observability.js';

const config = { origin: 'https://example.test', token: 'test-token', warehouseId: 'warehouse', catalog: 'workspace' };

function mockQueries(t, results) {
  const original = globalThis.fetch;
  const statements = [];
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (_url, options) => {
    statements.push(JSON.parse(options.body).statement);
    const result = results.shift();
    assert.ok(result, 'unexpected SQL request');
    return Response.json({ status: { state: 'SUCCEEDED' }, ...result });
  };
  return statements;
}

test('cost is restricted to the configured workspace and keeps unpriced usage visible', async t => {
  const statements = mockQueries(t, [
    { result: { data_array: [['12345']] } },
    { result: { data_array: [['JOBS', 'DBU', 'USD', '12.5', '4.20', '2'], ['JOBS', 'DBU', null, '-1', null, '1']] } },
  ]);
  const { groups } = await observability.getWorkspaceCost(config);
  assert.match(statements[0], /workspace_url/);
  assert.match(statements[1], /u\.workspace_id = '12345'/);
  assert.match(statements[1], /u\.account_id = p\.account_id/);
  assert.deepEqual(groups[1], { product: 'JOBS', unit: 'DBU', currency: null, quantity: -1, listCost: null, records: 1 });
});

test('performance groups aggregate workspace statements without exposing SQL text', async t => {
  const statements = mockQueries(t, [
    { result: { data_array: [['12345']] } },
    { result: { data_array: [['WAREHOUSE', 'warehouse', '3', '1', '120', '240']] } },
  ]);
  const { groups } = await observability.getWorkspacePerformance(config);
  assert.match(statements[1], /workspace_id = '12345'/);
  assert.doesNotMatch(statements[1], /statement_text|executed_by/);
  assert.deepEqual(groups[0], { computeType: 'WAREHOUSE', warehouseId: 'warehouse', count: 3, failed: 1, averageMs: 120, p95Ms: 240 });
});

test('ambiguous workspace identities and incomplete results fail closed', async t => {
  mockQueries(t, [
    { result: { data_array: [['12345'], ['67890']] } },
    { result: { data_array: [['12345']] } },
    { manifest: { total_row_count: 2 }, result: { data_array: [['JOBS', 'DBU', 'USD', '1', '1', '1']] } },
  ]);
  await assert.rejects(() => observability.getWorkspaceCost(config), /uniquely identify/);
  await assert.rejects(() => observability.getWorkspaceCost(config), /incomplete observability/);
});
