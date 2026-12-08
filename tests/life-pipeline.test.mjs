import assert from 'node:assert/strict';
import test from 'node:test';
import pipeline from '../apps/control-api/dist/life-pipeline.js';

const config = { origin: 'https://example.test', token: 'test-token', warehouseId: 'warehouse', catalog: 'workspace' };
const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

test('pipeline reports only the life project and returns limited run and error metadata', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (url) => {
    const request = new URL(url);
    if (request.pathname === '/api/2.0/pipelines') {
      return Response.json({ statuses: [
        { pipeline_id: id, name: 'ls-life-medallion', state: 'IDLE' },
        { pipeline_id: id, name: 'another-pipeline', state: 'RUNNING' },
      ] });
    }
    if (request.pathname.endsWith('/updates')) {
      return Response.json({ updates: [{ update_id: 'update', state: 'COMPLETED', start_time: '2026-01-01T00:00:00Z' }] });
    }
    assert.equal(request.searchParams.get('filter'), "level='ERROR'");
    return Response.json({ events: [{ timestamp: '2026-01-01T00:00:00Z', event_type: 'flow_progress', message: 'secret details' }], next_page_token: 'more' });
  };
  const result = await pipeline.getPipeline(config);
  assert.equal(result.pipeline.name, 'ls-life-medallion');
  assert.equal(result.pipeline.updates[0].state, 'COMPLETED');
  assert.equal(result.pipeline.errors[0].type, 'flow_progress');
  assert.equal(result.pipeline.moreErrors, true);
  assert.equal(JSON.stringify(result).includes('secret details'), false);
});

test('feed totals report zero and reject incomplete data rather than inventing totals', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const domains = ['premium_due', 'product', 'policy', 'claim', 'provider_invoice', 'financial_transaction'];
  let incomplete = false;
  let malformed = false;
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.match(body.statement, /ls_life_dlt_bronze/);
    assert.match(body.statement, /ls_life_dlt_silver/);
    return Response.json({ status: { state: 'SUCCEEDED' }, result: {
      data_array: domains.slice(0, incomplete ? 5 : 6).map(name => [name, malformed ? '' : '0', null, '0']),
    } });
  };
  assert.deepEqual((await pipeline.getFeeds(config)).feeds[0], {
    domain: 'premium_due', received: 0, lastArrival: null, rejected: 0,
  });
  incomplete = true;
  await assert.rejects(() => pipeline.getFeeds(config), /incomplete feed totals/);
  incomplete = false;
  malformed = true;
  await assert.rejects(() => pipeline.getFeeds(config), /invalid feed totals/);
});
