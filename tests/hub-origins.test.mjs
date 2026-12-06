import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DriveConnections, DriveController } from '../apps/control-api/dist/google-drive.js';
import { readHubOrigins, resolveHubOrigin } from '../apps/control-api/dist/hub-origins.js';

test('Hub origins keep a primary origin and validate additional origins', () => {
  const origins = readHubOrigins({
    NODE_ENV: 'production',
    HUB_ORIGIN: 'https://ls.tarundhillon.com',
    HUB_ADDITIONAL_ORIGINS: ' https://dnp.associates ',
  });
  assert.deepEqual(origins.map(origin => origin.origin), [
    'https://ls.tarundhillon.com',
    'https://dnp.associates',
  ]);
  assert.equal(
    resolveHubOrigin(origins, 'https', 'dnp.associates')?.origin,
    'https://dnp.associates',
  );
  assert.equal(resolveHubOrigin(origins, 'https', 'wrong.example'), undefined);
});

test('Hub origins reject unsafe or ambiguous configuration', () => {
  assert.throws(() => readHubOrigins({
    NODE_ENV: 'production', HUB_ORIGIN: 'http://127.0.0.1:4200',
  }), /Production requires HTTPS/);
  assert.throws(() => readHubOrigins({
    HUB_ORIGIN: 'https://ls.tarundhillon.com/path',
  }), /only an HTTPS origin/);
  assert.throws(() => readHubOrigins({
    HUB_ORIGIN: 'https://ls.tarundhillon.com',
    HUB_ADDITIONAL_ORIGINS: 'https://ls.tarundhillon.com/',
  }), /must be unique/);
});

test('Drive OAuth callbacks use the active Hub origin', () => {
  const controller = new DriveController(
    { mode: 'oidc', hubOrigin: request => request.get('origin') },
    new DriveConnections({}),
    {},
  );
  const request = { get: () => 'https://dnp.associates', headers: {}, sessionID: 'session-1' };
  const { authorizationUrl } = controller.connect(request, { cookie() {} }, {
    clientId: 'test.apps.googleusercontent.com', clientSecret: 'fixture',
  });
  assert.equal(
    new URL(authorizationUrl).searchParams.get('redirect_uri'),
    'https://dnp.associates/api/v1/drive/callback',
  );
});
