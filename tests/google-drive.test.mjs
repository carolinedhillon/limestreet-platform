import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { DriveConnections, GoogleDriveClient } from '../apps/control-api/dist/google-drive.js';

const client = {
  clientId: 'test.apps.googleusercontent.com',
  clientSecret: 'fixture',
  redirectUri: 'http://localhost:4200/api/v1/drive/callback',
};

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
  assert.deepEqual(controller.articles(), entries.map(({ slug, title }) => ({ slug, title })));
  assert.equal(controller.article('finance-controls'), 'drive-file-2');
  assert.throws(() => controller.article('drive-file-1'), /Article not found/);
  assert.deepEqual(read, ['drive-file-2']);
  process.env.GOOGLE_DRIVE_ARTICLES = JSON.stringify([entries[0], entries[0]]);
  assert.throws(() => controller.articles(), /configuration is invalid/);
});
