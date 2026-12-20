import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleProposals, ProposalsController, parseProposalContent, writeProposalBlob } from '../apps/control-api/dist/proposals.js';
import { AccessGuard } from '../apps/control-api/dist/auth.js';

test('proposal roles filter listings and deep links by exact assignment', () => {
  const entries = ['a/fdp', 'a/ai', 'b/fdp'].map(path => {
    const [client, slug] = path.split('/');
    return { client, slug, roles: ['admin', client, path] };
  });
  assert.deepEqual(visibleProposals(entries, ['a/fdp']), [entries[0]]);
  assert.deepEqual(visibleProposals(entries, ['a/fdp'], 'b', 'fdp'), []);
  assert.equal(visibleProposals(entries, ['a']).length, 2);
  assert.equal(visibleProposals(entries, ['admin']).length, 3);
  assert.deepEqual(visibleProposals(entries, ['publisher']), []);
});

test('proposal content validates discussion layouts and preserves legacy documents', () => {
  const legacy = parseProposalContent({ summary: 'Summary', sections: [{ title: 'Title', body: 'Body' }] });
  assert.equal(legacy.sections[0].body, 'Body');
  const draft = parseProposalContent({
    format: 'discussion', title: 'Discussion', summary: 'Summary',
    sections: [{ title: 'Framework', body: 'Body', layout: 'framework', banner: 'Leadership',
      groups: [{ title: 'Workstream', items: ['One', 'Two'] }], decision: 'Agree scope' }],
  });
  assert.deepEqual(draft.sections[0].groups[0].items, ['One', 'Two']);
  assert.equal(draft.sections[0].banner, 'Leadership');
  assert.throws(() => parseProposalContent({ summary: 'Summary', sections: [{ title: 'Title', body: 'Body', groups: [{ title: 'Invalid', items: [1] }] }] }));
  assert.throws(() => parseProposalContent({ summary: 'Summary', sections: [{ title: 'Title', body: 'Body', layout: 'unknown' }] }));
});

test('publication uses conditional writes and rejects stale versions', async () => {
  let options;
  const blob = { uploadData: async (_body, received) => { options = received; } };
  const content = { summary: 'Synthetic', sections: [] };
  await writeProposalBlob(blob, content, null, 'sample-actor');
  assert.deepEqual(options.conditions, { ifNoneMatch: '*' });
  assert.equal(options.metadata.published_by.length, 64);
  await writeProposalBlob(blob, content, '"version"', 'sample-actor');
  assert.deepEqual(options.conditions, { ifMatch: '"version"' });
  await assert.rejects(writeProposalBlob({ uploadData: async () => { throw { statusCode: 412 }; } }, content, '"stale"', 'sample-actor'), { status: 409 });
  await assert.rejects(writeProposalBlob({ uploadData: async () => { throw { statusCode: 403 }; } }, content, null, 'sample-actor'), { status: 503 });
});

test('Hub sessions cannot access proposal endpoints and role lists stay private', async () => {
  const request = { method: 'GET', session: { member: {} } };
  const identity = { mode: 'oidc', status: () => ({ signedIn: true }) };
  const guard = new AccessGuard({ get: key => key.description === 'route-access' ? 'proposal-session' : false }, identity);
  const context = { getHandler: () => null, switchToHttp: () => ({ getRequest: () => request }) };
  assert.throws(() => guard.canActivate(context), { status: 401 });
  request.session.member.proposalRoles = [];
  assert.ok(guard.canActivate(context));
  const controller = new ProposalsController(identity);
  await assert.rejects(controller.read(request), { status: 403 });
  await assert.rejects(controller.read(request, 'standard-life', 'fdp'), { status: 404 });
  request.session.member.proposalRoles = ['StandardLife.FDP.Reader'];
  const result = await controller.read(request);
  assert.equal(result.proposals.length, 1);
  assert.equal(result.proposals[0].roles, undefined);
  assert.equal(result.content, undefined);
});
