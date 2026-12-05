import assert from 'node:assert/strict';
import test from 'node:test';
import registry from '../apps/control-api/dist/registry.js';

const { validateRegistration } = registry;
const record = { id: 'example-1', name: 'Example', kind: 'page', backend: false };

test('registration trims the name and returns only catalogue fields', () => {
  assert.deepEqual(validateRegistration({ ...record, name: ' Example ', extra: true }), record);
});

test('registration rejects invalid bodies and field values', () => {
  const invalid = [
    null, [], 'example', {},
    { ...record, id: 'UPPERCASE' },
    { ...record, id: 'a'.repeat(64) },
    { ...record, name: '  ' },
    { ...record, name: 'a'.repeat(121) },
    { ...record, name: 'Bad\u0000Name' },
    { ...record, backend: 'yes' },
    { ...record, kind: 'application' },
    { ...record, kind: 'unknown' },
    { id: 'example-1', name: 'Example' },
    { id: 'example-1', name: 'Example', profile: 'unknown' },
  ];
  for (const body of invalid) {
    assert.throws(() => validateRegistration(body), { status: 400 });
  }
});

test('registration maps the retired profile field from older shared catalogues', () => {
  const legacy = { id: 'example-1', name: 'Example' };
  assert.deepEqual(validateRegistration({ ...legacy, profile: 'experience' }), { ...legacy, kind: 'page', backend: false });
  assert.deepEqual(validateRegistration({ ...legacy, profile: 'business' }), { ...legacy, kind: 'application', backend: true });
  assert.deepEqual(validateRegistration({ ...legacy, profile: 'intelligent' }), { ...legacy, kind: 'application', backend: true });
  assert.deepEqual(validateRegistration({ ...legacy, backend: false, profile: 'business' }), { ...legacy, kind: 'page', backend: false });
});

test('registration derives the kind from backend for catalogues that predate it', () => {
  assert.deepEqual(validateRegistration({ id: 'example-1', name: 'Example', backend: true }), { id: 'example-1', name: 'Example', kind: 'application', backend: true });
  assert.deepEqual(validateRegistration({ id: 'example-1', name: 'Example', backend: false }), { id: 'example-1', name: 'Example', kind: 'page', backend: false });
});

test('shared catalogue configuration requires an origin and token together', () => {
  const { readUpstream } = registry;
  assert.equal(readUpstream({}), undefined);
  assert.equal(readUpstream({ CATALOGUE_UPSTREAM: 'https://hub.example/', CATALOGUE_UPSTREAM_TOKEN: 't' }).apps.href, 'https://hub.example/api/v1/apps');
  assert.equal(readUpstream({ CATALOGUE_UPSTREAM: 'http://127.0.0.1:3000', CATALOGUE_UPSTREAM_TOKEN: 't' }).apps.href, 'http://127.0.0.1:3000/api/v1/apps');
  for (const env of [
    { CATALOGUE_UPSTREAM: 'https://hub.example' },
    { CATALOGUE_UPSTREAM_TOKEN: 't' },
    { CATALOGUE_UPSTREAM: 'http://hub.example', CATALOGUE_UPSTREAM_TOKEN: 't' },
    { CATALOGUE_UPSTREAM: 'https://hub.example/api', CATALOGUE_UPSTREAM_TOKEN: 't' },
    { CATALOGUE_UPSTREAM: 'https://user:pw@hub.example', CATALOGUE_UPSTREAM_TOKEN: 't' },
  ]) {
    assert.throws(() => readUpstream(env));
  }
});
