import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import {
  connectorContracts,
  validateConnectorGrant,
} from '../apps/control-api/dist/connectors.js';

test('connector catalog exposes scoped contracts without secret values', () => {
  assert.deepEqual(
    connectorContracts.map(contract => contract.id),
    ['github-repository', 'azure-storage'],
  );
  assert.ok(connectorContracts.every(contract => contract.scopes.length > 0));
  assert.ok(connectorContracts.every(contract => !('secret' in contract)));
});

test('GitHub grant requires a secret reference and approved scopes', () => {
  const grant = validateConnectorGrant({
    applicationId: 'team-notes',
    connectorId: 'github-repository',
    secretRef: 'GITHUB_TEAM_NOTES_APP_PRIVATE_KEY',
    scopes: ['contents:write', 'metadata:read'],
  });
  assert.equal(grant.applicationId, 'team-notes');
  assert.equal(grant.secretRef, 'GITHUB_TEAM_NOTES_APP_PRIVATE_KEY');
  assert.deepEqual(grant.scopes, ['contents:write', 'metadata:read']);
  assert.equal(grant.expiresAt, null);

  assert.throws(
    () => validateConnectorGrant({
      applicationId: 'team-notes',
      connectorId: 'github-repository',
      secretRef: 'GITHUB_PRIVATE_KEY',
      scopes: ['repo:admin'],
    }),
    BadRequestException,
  );
  assert.throws(
    () => validateConnectorGrant({
      applicationId: 'team-notes',
      connectorId: 'github-repository',
      scopes: ['metadata:read'],
    }),
    BadRequestException,
  );
});

test('managed identity grant rejects secret references and validates expiry', () => {
  const grant = validateConnectorGrant({
    applicationId: 'reference-app',
    connectorId: 'azure-storage',
    scopes: ['blob:data-contributor'],
    expiresAt: '2027-01-01T00:00:00Z',
  });
  assert.equal(grant.secretRef, undefined);
  assert.equal(grant.expiresAt, '2027-01-01T00:00:00.000Z');

  assert.throws(
    () => validateConnectorGrant({
      applicationId: 'reference-app',
      connectorId: 'azure-storage',
      secretRef: 'AZURE_STORAGE_KEY',
      scopes: ['blob:data-contributor'],
    }),
    BadRequestException,
  );
});
