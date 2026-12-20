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

test('discussion navigation metadata and linked pillars survive parsing', () => {
  const content = { format: 'discussion', summary: 'Summary', sections: [
    { id: 'direction', icon: 'account_tree', title: 'Direction', description: 'Four priorities', body: 'A shared direction',
      layout: 'pillars', groups: [{ title: 'Platform', icon: 'foundation', description: 'Reliable foundations',
        target: 'platform', items: [] }] },
    { id: 'opportunities', title: 'Opportunities', body: 'Candidates for discovery',
      groups: [{ id: 'platform', title: 'Platform', items: ['First priority'] }] },
    { id: 'team', icon: 'groups', title: 'Team', body: 'A multidisciplinary capability', layout: 'team' },
  ] };
  const parsed = parseProposalContent(content);
  assert.equal(parsed.sections[0].description, 'Four priorities');
  assert.equal(parsed.sections[0].groups[0].target, 'platform');
  assert.equal(parsed.sections[1].groups[0].id, 'platform');
  assert.equal(parsed.sections[2].layout, 'team');
  const withEntries = parseProposalContent({ summary: 'Summary', sections: [{ title: 'Pillars', body: 'Body', groups: [
    { title: 'Pillar', items: [], entries: [{ title: 'Entry', description: 'Detail', icon: 'insights' }, { title: 'Bare' }] },
  ] }] });
  assert.equal(withEntries.sections[0].groups[0].entries[0].icon, 'insights');
  assert.equal(withEntries.sections[0].groups[0].entries[1].description, undefined);
  assert.throws(() => parseProposalContent({ summary: 'Summary', sections: [{ title: 'Pillars', body: 'Body', groups: [{ title: 'Pillar', items: [], entries: [{ description: 'No title' }] }] }] }));
  const withPeople = parseProposalContent({ summary: 'Summary', sections: [{
    title: 'Team', body: 'Body', footer: 'Footer', footerIcon: 'auto_awesome',
    people: { title: 'The team', items: [{ name: 'A Person', role: 'Role', description: 'Blurb' }, { name: 'B Person', role: 'Role' }] },
    clients: { title: 'Clients' },
  }] });
  assert.equal(withPeople.sections[0].footerIcon, 'auto_awesome');
  assert.equal(withPeople.sections[0].people.items[0].description, 'Blurb');
  assert.equal(withPeople.sections[0].clients.title, 'Clients');
  assert.throws(() => parseProposalContent({ summary: 'Summary', sections: [{ title: 'Team', body: 'Body', people: { items: [{ name: 'No role' }] } }] }));
  assert.throws(() => parseProposalContent({ summary: 'Summary', sections: [{ title: 'Team', body: 'Body', clients: { title: 1 } }] }));
  for (const target of ['https://example.com', '#platform', '', 'platform?query']) {
    assert.throws(() => parseProposalContent({ ...content, sections: [{
      ...content.sections[0], groups: [{ ...content.sections[0].groups[0], target }],
    }] }));
  }
  assert.throws(() => parseProposalContent({ ...content, sections: [{
    ...content.sections[0], groups: [{ title: 'Missing target', items: [] }],
  }] }));
});

test('roadmaps survive content parsing and reject invalid timing and work types', () => {
  const bar = { title: 'Initial delivery', description: 'A synthetic outcome', icon: 'task_alt',
    category: 'backlog', start: 1, end: 3, details: 'Longer explanation', activities: ['Do the work'], outcomes: ['A result'] };
  const roadmap = {
    milestones: [{ title: 'First demonstration', month: 3 }],
    lanes: [{ title: 'Delivery', description: 'Prioritised backlog', icon: 'fast_forward', bars: [bar] }],
  };
  const content = { summary: 'Summary', sections: [{ title: 'Roadmap', body: 'Indicative', roadmap }] };
  assert.deepEqual(parseProposalContent(content).sections[0].roadmap, roadmap);
  for (const invalid of [
    { start: 0 }, { end: 13 }, { start: 1.5 }, { start: 4, end: 3 }, { category: 'unknown' }, { description: 42 },
    { details: 42 }, { activities: 'not a list' }, { outcomes: [1] },
  ]) {
    assert.throws(() => parseProposalContent({ ...content, sections: [{
      ...content.sections[0], roadmap: { ...roadmap, lanes: [{ ...roadmap.lanes[0], bars: [{ ...bar, ...invalid }] }] },
    }] }));
  }
  assert.throws(() => parseProposalContent({ ...content, sections: [{
    ...content.sections[0], roadmap: { ...roadmap, milestones: [{ month: 13, title: 'Invalid' }] },
  }] }));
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
