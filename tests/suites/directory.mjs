const appId = 'c0c11210-56f2-4a05-a117-4d005758e619';
const person = { id: 'guest', mail: 'alex@example.test', displayName: 'Alex Morgan' };
const roles = ['StandardLife.FDP.Reader', 'StandardLife.Reader', 'Proposals.Admin'];
export const inherited = 'inherited_assignment_1234';
export const direct = 'direct_assignment_1234567';
export function directory(AccessManagement) {
  const state = { assigned: false, invitations: 0, audit: [] };
  const graph = {
    async request(method, path, body) {
      if (path.startsWith('/servicePrincipals(')) return { id: appId };
      if (path.startsWith('/servicePrincipals/' + appId + '?')) return {
        id: appId, displayName: 'Proposals', appRoles: roles.map(value => ({
          value, id: value, displayName: value, isEnabled: true, allowedMemberTypes: ['User'],
        })),
      };
      if (path.includes('/appRoleAssignedTo')) {
        if (method === 'POST' && body.appRoleId === roles[0]) { state.assigned = true; return {}; }
        if (method === 'DELETE' && path.endsWith('/' + direct)) { state.assigned = false; return; }
        if (method === 'GET') return { value: [
          { id: inherited, principalType: 'User', principalDisplayName: 'Client lead', principalId: 'lead', appRoleId: roles[1] },
          ...(state.assigned ? [{ id: direct, principalType: 'User', principalDisplayName: person.displayName, principalId: person.id, appRoleId: roles[0] }] : []),
        ] };
      }
      if (path.startsWith('/users?')) return { value: state.external && !state.invitations ? [] : [person] };
      if (path === '/invitations') { state.invitations++; return { invitedUser: person }; }
      if (path.includes('/appRoleAssignments')) return { value: state.assigned ? [{ appRoleId: roles[0] }] : [] };
      if (path === '/directoryObjects/getByIds') return { value: [person] };
      throw new Error('Unexpected directory request');
    },
  };
  const manager = new AccessManagement({ graph, apps: [] });
  manager.pool = { query: async (_, args) => { if (args) state.audit.push(args[2]); }, end: async () => {} };
  return { manager, state };
}
