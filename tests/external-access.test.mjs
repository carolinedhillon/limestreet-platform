import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { validateGuestInvite } from '../apps/control-api/dist/external-access.js';

test('external guest invites are scoped and bounded', () => {
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const invite = validateGuestInvite({
    applicationId: 'discussion-studio',
    label: 'External reviewer',
    scopes: ['catalogue:read', 'release:read'],
    expiresAt,
  });
  assert.equal(invite.label, 'External reviewer');
  assert.deepEqual(invite.scopes, ['catalogue:read', 'release:read']);

  assert.throws(
    () => validateGuestInvite({
      applicationId: 'Discussion Studio',
      label: 'Reviewer',
      scopes: ['release:write'],
    }),
    BadRequestException,
  );
  assert.throws(
    () => validateGuestInvite({
      applicationId: 'discussion-studio',
      label: 'Reviewer',
      scopes: ['release:read'],
      expiresAt: '2020-01-01T00:00:00Z',
    }),
    BadRequestException,
  );
});
