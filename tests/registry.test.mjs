import assert from 'node:assert/strict';
import test from 'node:test';
import registry from '../apps/control-api/dist/registry.js';

const { validateRegistration } = registry;
const record = { id: 'example-1', name: 'Example', profile: 'experience' };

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
    { ...record, profile: 'unknown' },
  ];
  for (const body of invalid) {
    assert.throws(() => validateRegistration(body), { status: 400 });
  }
});
