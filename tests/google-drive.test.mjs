import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { parse } from 'yaml';
import { articleTemplate, DriveConnections, GoogleDriveClient } from '../apps/control-api/dist/google-drive.js';

const client = {
  clientId: 'test.apps.googleusercontent.com',
  clientSecret: 'fixture',
  redirectUri: 'http://localhost:4200/api/v1/drive/callback',
};

test('a new article template keeps quotes and colons in the title as valid YAML', () => {
  const title = 'Claims: "close" & reserves\nnext line';
  assert.equal(parse(articleTemplate(title)).title, title);
});

test('binds consent to one browser and exchanges a matching state only once', async () => {
  const exchanges = [];
  const drive = new DriveConnections({
    async exchange(credentials, params) {
      exchanges.push({ credentials, params });
      return { accessToken: 'access', expiresAt: Date.now() + 60_000 };
    },
  });
  const { id, browser } = drive.create('session-1');
  const otherBrowser = drive.create('session-1').browser;
  const url = new URL(drive.begin(browser, client));
  const state = url.searchParams.get('state');
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('redirect_uri'), client.redirectUri);
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.metadata.readonly');
  assert.equal(url.searchParams.has('client_secret'), false);
  assert.equal(drive.find(id, 'session-2'), undefined);
  assert.equal(await drive.complete(otherBrowser, state, 'code'), false);
  assert.equal(await drive.complete(browser, 'wrong-state', 'code'), false);
  assert.equal(await drive.complete(browser, state, 'code'), true);
  assert.equal(await drive.complete(browser, state, 'code'), false);
  assert.equal(exchanges.length, 1);
  assert.equal(createHash('sha256').update(exchanges[0].params.code_verifier).digest('base64url'),
    url.searchParams.get('code_challenge'));
  drive.disconnect(id, 'session-2');
  assert.ok(drive.find(id, 'session-1'));
  drive.disconnect(id, 'session-1');
  assert.equal(drive.find(id, 'session-1'), undefined);
});

test('refreshes expired tokens and forwards a Drive page token', async () => {
  const drive = new DriveConnections({
    async exchange(_credentials, params) {
      if (params.grant_type === 'authorization_code') {
        return { accessToken: 'expired', refreshToken: 'refresh', expiresAt: 0 };
      }
      assert.deepEqual(params, { grant_type: 'refresh_token', refresh_token: 'refresh' });
      return { accessToken: 'renewed', expiresAt: Date.now() + 60_000 };
    },
    async list(token, pageToken) {
      assert.equal(token, 'renewed');
      assert.equal(pageToken, 'page-2');
      return { files: [{ id: 'file', name: 'Example' }] };
    },
  });
  const { browser } = drive.create('local');
  await assert.rejects(drive.files(browser), /Connect Google Drive/);
  const url = new URL(drive.begin(browser, client));
  await drive.complete(browser, url.searchParams.get('state'), 'code');
  await assert.rejects(drive.files(browser, ['invalid']), /Invalid page token/);
  assert.deepEqual(await drive.files(browser, 'page-2'), { files: [{ id: 'file', name: 'Example' }] });
});

test('a logo connection requests and refreshes the explicitly granted write scope', async () => {
  const writeScope = 'https://www.googleapis.com/auth/drive';
  const requested = [];
  const drive = new DriveConnections({
    async exchange(_client, params, scope) {
      requested.push(scope);
      return params.grant_type === 'authorization_code'
        ? { accessToken: 'expired', refreshToken: 'refresh', expiresAt: 0 }
        : { accessToken: 'fresh', expiresAt: Date.now() + 60_000 };
    },
  });
  const { browser } = drive.create('local');
  const url = new URL(drive.begin(browser, client, writeScope));
  assert.equal(url.searchParams.get('scope'), writeScope);
  assert.equal(await drive.complete(browser, url.searchParams.get('state'), 'code'), true);
  await assert.rejects(drive.token(browser), /required permissions/);
  assert.equal(await drive.token(browser, writeScope), 'fresh');
  assert.deepEqual(requested, [writeScope, writeScope]);
});

test('requests only untrashed file metadata from the Google Drive API', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin + url.pathname, 'https://www.googleapis.com/drive/v3/files');
    assert.equal(url.searchParams.get('q'), 'trashed = false');
    assert.equal(url.searchParams.get('fields'), 'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)');
    assert.equal(options.headers.Authorization, 'Bearer fixture');
    return Response.json({ files: [], nextPageToken: 'more' });
  });
  assert.deepEqual(await new GoogleDriveClient().list('fixture'), { files: [], nextPageToken: 'more' });
});

test('the articles folder check reports edit rights and whether it is in a Shared Drive, without writing', async t => {
  t.mock.method(GoogleDriveClient.prototype, 'folderToken', async () => 'fixture');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ method: options.method ?? 'GET', url: url.toString() });
    return Response.json({ name: 'limestreet', mimeType: 'application/vnd.google-apps.folder', capabilities: { canEdit: true, canAddChildren: false } });
  });
  assert.deepEqual(await new GoogleDriveClient().checkArticlesFolder('folder-1'), {
    folderName: 'limestreet', canEdit: true, canAddChildren: false, sharedDrive: false,
  });
  assert.deepEqual(requests.map(request => request.method), ['GET']);
  assert.match(decodeURIComponent(requests[0].url), /fields=name,mimeType,trashed,driveId,capabilities\(canEdit,canAddChildren\)/);
});

test('publishes multiple articles by slug without exposing Drive IDs in the index', async t => {
  const { DriveController } = await import('../apps/control-api/dist/google-drive.js');
  const previous = process.env.GOOGLE_DRIVE_ARTICLES;
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_DRIVE_ARTICLES;
    else process.env.GOOGLE_DRIVE_ARTICLES = previous;
  });
  const entries = [
    { slug: 'month-end-close', title: 'Month-end close', fileId: 'drive-file-1' },
    { slug: 'finance-controls', title: 'Finance controls', fileId: 'drive-file-2' },
  ];
  process.env.GOOGLE_DRIVE_ARTICLES = JSON.stringify(entries);
  const read = [];
  const controller = new DriveController(null, null, { readArticle: id => { read.push(id); return id; } });
  assert.deepEqual(controller.articles(), [...entries.map(({ slug, title }) => ({ slug, title })), { slug: 'offerings', title: 'AI-driven enterprise solutions' }]);
  assert.equal(controller.article('finance-controls'), 'drive-file-2');
  assert.deepEqual(controller.manageArticles()[1], { slug: 'finance-controls', title: 'Finance controls', editUrl: 'https://drive.google.com/file/d/drive-file-2/edit' });
  assert.throws(() => controller.article('drive-file-1'), /Article not found/);
  assert.deepEqual(read, ['drive-file-2']);
  const offerings = { slug: 'offerings', title: 'Our practice', fileId: 'drive-offerings' };
  process.env.GOOGLE_DRIVE_ARTICLES = JSON.stringify([offerings]);
  assert.deepEqual(controller.articles(), [{ slug: offerings.slug, title: offerings.title }]);
  assert.equal(controller.article(offerings.slug), offerings.fileId);
  process.env.GOOGLE_DRIVE_ARTICLES = JSON.stringify([entries[0], entries[0]]);
  assert.throws(() => controller.articles(), /configuration is invalid/);
});

test('built-in offerings expose the configured client contacts only in local mode', async t => {
  const { DriveController } = await import('../apps/control-api/dist/google-drive.js');
  const previous = { ...process.env };
  t.after(() => {
    for (const key of ['GOOGLE_DRIVE_ARTICLES', 'LOCAL_OFFERINGS_CLIENTS']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  process.env.GOOGLE_DRIVE_ARTICLES = '[]';
  process.env.LOCAL_OFFERINGS_CLIENTS = '{"Example firm":"Example contact"}';
  const load = mode => new DriveController({ mode }, null, null).article('offerings').article.sections;
  const sections = Object.fromEntries(load('local').map(section => [section.id, section]));
  const { offerings, clients, team, alliances } = sections;
  assert.equal(offerings.entries.length, 4);
  for (const { differentiators } of offerings.entries) {
    assert.ok(Array.isArray(differentiators) && differentiators.length >= 2);
    assert.ok(differentiators.every(point => typeof point === 'string' && point.trim()));
  }
  assert.equal(alliances.heading, 'Alliances');
  assert.equal(alliances.layout, 'columns');
  assert.ok(alliances.entries.length > 0);
  assert.ok(alliances.entries.every(entry => entry.label && entry.text));
  assert.equal(clients.layout, 'columns');
  assert.deepEqual(clients.entries.map(({ label, text }) => [label, text]), [['Example firm', 'Example contact']]);
  assert.equal(team.layout, 'columns');
  assert.equal(team.entries.length, 4);
  assert.ok(team.entries.every(entry => entry.text && entry.icon));
  assert.match(team.body, /five to six/);
  assert.deepEqual(load('oidc').find(section => section.id === 'clients').entries, []);
  process.env.LOCAL_OFFERINGS_CLIENTS = '[]';
  assert.throws(() => load('local'), /client directory is invalid/);
});

test('the optional research finding and its sources are only included in local offerings', async t => {
  const { DriveController } = await import('../apps/control-api/dist/google-drive.js');
  const previous = { ...process.env };
  t.after(() => {
    for (const key of ['GOOGLE_DRIVE_ARTICLES', 'LOCAL_OFFERINGS_RESEARCH']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  process.env.GOOGLE_DRIVE_ARTICLES = '[]';
  const load = mode => new DriveController({ mode }, null, null).article('offerings');
  delete process.env.LOCAL_OFFERINGS_RESEARCH;
  assert.ok(!load('local').article.sections.some(section => section.id === 'restrictions'));

  const research = {
    heading: 'Example research finding',
    body: 'The reviewed schedule names an owner for each handover.',
    bullets: ['The lead reviewer signs each handover.'],
    sources: [{ label: 'Example working paper', url: 'https://records.example.org/handover' }],
  };
  process.env.LOCAL_OFFERINGS_RESEARCH = JSON.stringify(research);
  const found = load('local').article.sections.find(section => section.id === 'restrictions');
  assert.ok(found);
  assert.equal(found.heading, research.heading);
  assert.equal(found.body, research.body);
  assert.deepEqual(found.bullets, research.bullets);
  assert.deepEqual(found.sources, research.sources);

  const shared = load('oidc');
  assert.ok(!shared.article.sections.some(section => section.id === 'restrictions'));
  const serialized = JSON.stringify(shared);
  for (const value of [research.body, ...research.bullets, research.sources[0].url]) {
    assert.ok(!serialized.includes(value));
  }
  process.env.LOCAL_OFFERINGS_RESEARCH = JSON.stringify({
    ...research, sources: [{ label: 'Unsecured source', url: 'http://records.example.org/handover' }],
  });
  assert.throws(() => load('local'));
  assert.deepEqual(load('oidc'), shared);
});
