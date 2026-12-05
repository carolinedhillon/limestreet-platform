import assert from 'node:assert/strict';
import test from 'node:test';
import { appNames, containerAppBody, dnsRecords, githubSubject } from '../scripts/provision-azure-app.mjs';

test('Azure app names fit Azure and PostgreSQL limits and use the app subdomain', () => {
  const names = appNames('programme-portal', 'tarundhillon.com');
  assert.equal(names.host, 'programme-portal.tarundhillon.com');
  assert.equal(names.containerApp, 'programme-portal');
  assert.equal(names.database, 'programme_portal_staging');
  assert.equal(names.login, 'programme_portal_staging_app');
  assert.match(names.setupJob, /^dbsetup-[0-9a-f]{10}$/);
  assert.notEqual(names.setupJob, appNames('finance-hub', 'tarundhillon.com').setupJob);
  for (const [id, domain] of [['a'.repeat(33), 'example.com'], ['bad-', 'example.com'], ['Upper', 'example.com'], ['ok', 'not a domain']]) {
    assert.throws(() => appNames(id, domain));
  }
});

test('GitHub subjects keep the repository prefix and allow only main', () => {
  assert.equal(githubSubject('repo:org@1/app@2'), 'repo:org@1/app@2:ref:refs/heads/main');
  assert.throws(() => githubSubject('repo:org/app:ref:refs/heads/other'));
});

test('DNS records point the subdomain at the Container App and prove ownership', () => {
  const names = appNames('programme-portal', 'tarundhillon.com');
  assert.deepEqual(dnsRecords(names, 'programme-portal.example.azurecontainerapps.io', 'ABC'), [
    { type: 'CNAME', name: 'programme-portal.tarundhillon.com', value: 'programme-portal.example.azurecontainerapps.io' },
    { type: 'TXT', name: 'asuid.programme-portal.tarundhillon.com', value: 'ABC' },
  ]);
});

test('Container App definition keeps secrets out of plain environment values', () => {
  const body = containerAppBody({
    location: 'ukwest', environmentId: '/env', pullIdentity: '/identity', registry: 'r.azurecr.io', image: 'r.azurecr.io/a:1',
    host: 'a.example.com', issuer: 'https://login.example/v2.0', clientId: 'client',
    secrets: { databaseUrl: 'postgresql://secret', clientSecret: 'client-secret', sessionKey: 'session-secret' },
  });
  const [container] = body.properties.template.containers;
  const env = Object.fromEntries(container.env.map(item => [item.name, item.value ?? { secretRef: item.secretRef }]));
  assert.equal(env.APP_ORIGIN, 'https://a.example.com');
  assert.deepEqual(env.DATABASE_URL, { secretRef: 'database-url' });
  assert.deepEqual(env.OIDC_CLIENT_SECRET, { secretRef: 'oidc-client' });
  assert.deepEqual(env.SESSION_SECRET, { secretRef: 'session-key' });
  assert.doesNotMatch(JSON.stringify(container), /secret@|client-secret|session-secret/);
  assert.equal(body.properties.configuration.ingress.allowInsecure, false);
});
