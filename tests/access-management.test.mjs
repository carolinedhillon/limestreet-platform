import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AccessManagement, GraphError, createAccessConfig, validateAssignment,
} from '../apps/control-api/dist/access-management.js';

const hub = '93946bd4-8c1c-4ce2-9643-e6cd13c7402d';
const other = 'da854c53-e90d-41d2-8338-f056218e8af8';
const roles = [
  { id: 'r-reader', value: 'reader', displayName: 'Reader', description: '', isEnabled: true, allowedMemberTypes: ['User'] },
  { id: 'r-publisher', value: 'publisher', displayName: 'Publisher', description: '', isEnabled: true, allowedMemberTypes: ['User'] },
  { id: 'r-worker', value: 'worker', displayName: 'Worker', description: '', isEnabled: true, allowedMemberTypes: ['Application'] },
];
const actor = { subject: 'sub-1', name: 'Pat Publisher', objectId: 'actor-object' };

function manager(routes) {
  const calls = [];
  const audit = [];
  const graph = {
    async request(method, path, body) {
      calls.push({ method, path, body });
      for (const [pattern, reply] of routes) {
        if (pattern.test(method + ' ' + path)) return typeof reply === 'function' ? reply(body, calls) : reply;
      }
      throw new GraphError(404);
    },
  };
  const service = new AccessManagement({ graph, apps: [hub] });
  service.pool = {
    async query(sql, params) {
      if (sql.includes('INSERT INTO access_audit')) audit.push(params);
      return { rows: [] };
    },
    async end() {},
  };
  service.sleep = async () => {};
  return { service, calls, audit };
}

const principal = [/^GET \/servicePrincipals\/[^/]+\?/, { id: hub, displayName: 'Lime Street Staging', appRoles: roles }];

test('access management stays off until both the identity and app allowlist are configured', t => {
  const keys = ['ACCESS_IDENTITY_CLIENT_ID', 'ACCESS_APPS', 'AUTH_MODE'];
  const previous = keys.map(key => process.env[key]);
  t.after(() => keys.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  for (const key of keys) delete process.env[key];
  assert.equal(createAccessConfig(), null);
  process.env.ACCESS_APPS = hub;
  assert.throws(() => createAccessConfig(), /ACCESS_IDENTITY_CLIENT_ID/);
  process.env.ACCESS_IDENTITY_CLIENT_ID = '6ccafa7a-f94b-443a-9cb9-b4916ad9f279';
  process.env.ACCESS_APPS = hub + ',not-an-id';
  assert.throws(() => createAccessConfig(), /ACCESS_APPS/);
  process.env.ACCESS_APPS = hub + ', ' + other.toUpperCase();
  assert.deepEqual(createAccessConfig().apps, [hub, other]);
  process.env.AUTH_MODE = 'local';
  assert.equal(createAccessConfig(), null);
});

test('access requests only target allowlisted apps, plain email addresses and named roles', () => {
  const valid = validateAssignment({ appId: hub, email: ' New.User@Example.com ', roles: ['reader', 'reader'] }, [hub]);
  assert.deepEqual(valid, { appId: hub, email: 'new.user@example.com', roles: ['reader'], invite: false });
  assert.throws(() => validateAssignment({ appId: other, email: 'a@example.com', roles: ['reader'] }, [hub]), /managed by Limestreet/);
  assert.throws(() => validateAssignment({ appId: hub, email: "x' or 1 eq 1@example.com", roles: ['reader'] }, [hub]), /valid email/);
  assert.throws(() => validateAssignment({ appId: hub, email: 'a@example.com', roles: [] }, [hub]), /at least one role/);
});

test('assigning an existing user adds only missing roles and audits each grant', async () => {
  const { service, calls, audit } = manager([
    principal,
    [/^GET \/users\?\$filter=mail eq 'new@example.com'/, { value: [{ id: 'user-1', displayName: 'New User', mail: 'new@example.com' }] }],
    [/^GET \/users\/user-1\/appRoleAssignments/, { value: [{ id: 'a1', appRoleId: 'r-reader', principalId: 'user-1' }] }],
    [/^POST \/servicePrincipals\/.+\/appRoleAssignedTo$/, {}],
  ]);
  const result = await service.assign(actor, { appId: hub, email: 'new@example.com', roles: ['reader', 'publisher'] });
  assert.deepEqual(result.added, ['publisher']);
  assert.deepEqual(result.unchanged, ['reader']);
  const grant = calls.find(call => call.method === 'POST');
  assert.deepEqual(grant.body, { principalId: 'user-1', resourceId: hub, appRoleId: 'r-publisher' });
  assert.equal(audit.length, 1);
  assert.deepEqual(audit[0].slice(0, 7), ['sub-1', 'Pat Publisher', 'assigned', hub, 'user-1', 'New User', 'publisher']);
  await assert.rejects(service.assign(actor, { appId: hub, email: 'new@example.com', roles: ['worker'] }), /Unknown role worker/);
});

test('unknown people are reported, then invited and assigned once the directory catches up', async () => {
  let attempts = 0;
  const { service, audit } = manager([
    principal,
    [/^GET \/users\?/, { value: [] }],
    [/^POST \/invitations$/, { invitedUser: { id: 'guest-1' } }],
    [/^POST \/servicePrincipals\/.+\/appRoleAssignedTo$/, () => {
      if (++attempts < 3) throw new GraphError(404);
      return {};
    }],
  ]);
  await assert.rejects(service.assign(actor, { appId: hub, email: 'guest@partner.com', roles: ['reader'] }),
    error => error.getStatus() === 404 && error.getResponse().code === 'user-not-found');
  const result = await service.assign(actor, { appId: hub, email: 'guest@partner.com', roles: ['reader'], invite: true });
  assert.equal(result.invited, true);
  assert.deepEqual(result.added, ['reader']);
  assert.equal(attempts, 3);
  assert.deepEqual(audit.map(row => row[2]), ['invited', 'assigned']);
});

test('removal refuses the signed-in publisher’s own access and audits other removals', async () => {
  const { service, calls, audit } = manager([
    principal,
    [/^GET \/servicePrincipals\/.+\/appRoleAssignedTo/, { value: [
      { id: 'selfAssignment000000000000', appRoleId: 'r-publisher', principalId: 'actor-object', principalType: 'User', principalDisplayName: 'Pat Publisher' },
      { id: 'otherAssignment00000000000', appRoleId: 'r-reader', principalId: 'user-2', principalType: 'User', principalDisplayName: 'Sam Reader' },
    ] }],
    [/^POST \/directoryObjects\/getByIds$/, { value: [{ id: 'user-2', mail: 'sam@example.com' }] }],
    [/^DELETE /, undefined],
  ]);
  await assert.rejects(service.remove(actor, hub, 'selfAssignment000000000000'), /cannot remove your own access/);
  assert.equal(calls.some(call => call.method === 'DELETE'), false);
  await service.remove(actor, hub, 'otherAssignment00000000000');
  assert.ok(calls.some(call => call.method === 'DELETE' && call.path.endsWith('/appRoleAssignedTo/otherAssignment00000000000')));
  assert.deepEqual(audit[0].slice(2, 7), ['removed', hub, 'user-2', 'Sam Reader', 'reader']);
  await assert.rejects(service.remove(actor, other, 'otherAssignment00000000000'), /Invalid access assignment/);
});

test('Graph permission failures explain what to fix', async () => {
  const { service } = manager([[/^GET \/servicePrincipals/, () => { throw new GraphError(403, 'Authorization_RequestDenied'); }]]);
  await assert.rejects(service.overview(), /Check the access identity’s Graph permissions/);
});
