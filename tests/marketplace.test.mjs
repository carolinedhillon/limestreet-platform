import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { validateArtifact } from '../apps/control-api/dist/marketplace.js';

test('marketplace validates immutable versioned artifacts', () => {
  const artifact = validateArtifact({
    id: 'release-check',
    kind: 'skill',
    name: 'Release check',
    description: 'Verifies an approved preview digest.',
    version: '1.0.0',
    digest: 'a'.repeat(64),
  });
  assert.equal(artifact.version, '1.0.0');
  assert.equal(artifact.digest, 'a'.repeat(64));

  assert.throws(
    () => validateArtifact({
      id: '../escape',
      kind: 'skill',
      name: 'Escape',
      description: 'Invalid',
      version: '1.0',
      digest: 'x',
    }),
    BadRequestException,
  );
});
