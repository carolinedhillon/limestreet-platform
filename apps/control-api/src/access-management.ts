import { ManagedIdentityCredential, type TokenCredential } from '@azure/identity';
import {
  BadGatewayException, BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get,
  Inject, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Req, ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { access, Identity, type Actor } from './auth';
import { createPool } from './database';

const graphOrigin = 'https://graph.microsoft.com/v1.0';
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const email = /^[^\s@'"\\,;<>()]+@[^\s@'"\\,;<>()]+\.[^\s@'"\\,;<>()]+$/;
const assignmentId = /^[A-Za-z0-9_-]{20,64}$/;
// Users invited moments ago can take a few seconds to replicate across the directory.
const inviteRetryDelays = [2_000, 4_000, 8_000];

export class GraphError extends Error {
  constructor(readonly status: number, readonly code = '') {
    super('Microsoft Graph request failed with ' + status + (code ? ' ' + code : ''));
  }
}

export interface GraphClient {
  request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T>;
}

export type AccessConfig = { graph: GraphClient; apps: string[] };
export const ACCESS_CONFIG = Symbol('access-config');

class ManagedIdentityGraph implements GraphClient {
  constructor(private readonly credential: TokenCredential) {}

  async request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
    const url = path.startsWith(graphOrigin + '/') ? path : graphOrigin + path;
    if (!url.startsWith(graphOrigin + '/')) throw new Error('Refusing a non-Graph URL');
    let response: Response;
    try {
      const token = await this.credential.getToken('https://graph.microsoft.com/.default');
      if (!token) throw new Error('No Graph token');
      response = await fetch(url, {
        method,
        headers: {
          authorization: 'Bearer ' + token.token,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new GraphError(503, 'unreachable');
    }
    if (response.status === 204) return undefined as T;
    const payload = await response.json().catch(() => ({})) as { error?: { code?: string } };
    if (!response.ok) throw new GraphError(response.status, payload.error?.code);
    return payload as T;
  }
}

/** Reads the Graph identity and app allowlist, or returns null when access management is not configured. */
export function createAccessConfig(): AccessConfig | null {
  const { ACCESS_IDENTITY_CLIENT_ID, ACCESS_APPS, AUTH_MODE } = process.env;
  if (AUTH_MODE === 'local' || (!ACCESS_IDENTITY_CLIENT_ID && !ACCESS_APPS)) return null;
  const apps = [...new Set((ACCESS_APPS ?? '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean))];
  if (!ACCESS_IDENTITY_CLIENT_ID || !uuid.test(ACCESS_IDENTITY_CLIENT_ID) || !apps.length || apps.some(id => !uuid.test(id))) {
    throw new Error('ACCESS_IDENTITY_CLIENT_ID and ACCESS_APPS must contain managed identity and service principal IDs');
  }
  return { graph: new ManagedIdentityGraph(new ManagedIdentityCredential(ACCESS_IDENTITY_CLIENT_ID)), apps };
}

type GraphRole = { id: string; value: string | null; displayName: string; description: string; isEnabled: boolean; allowedMemberTypes: string[] };
type GraphAssignment = { id: string; appRoleId: string; principalId: string; principalType: string; principalDisplayName: string | null; createdDateTime?: string };
type GraphUser = { id: string; displayName: string | null; mail: string | null; userPrincipalName: string | null };
type Page<T> = { value: T[]; '@odata.nextLink'?: string };
type AppRole = { id: string; value: string; name: string; description: string };
type ManagedApp = { id: string; name: string; roles: AppRole[] };

export function validateAssignment(body: unknown, apps: string[]) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid access request');
  const value = body as Record<string, unknown>;
  const appId = typeof value.appId === 'string' ? value.appId.trim().toLowerCase() : '';
  if (!apps.includes(appId)) throw new BadRequestException('Choose an application managed by Limestreet');
  const address = typeof value.email === 'string' ? value.email.trim().toLowerCase() : '';
  if (address.length > 254 || !email.test(address)) throw new BadRequestException('Enter a valid email address');
  if (!Array.isArray(value.roles) || !value.roles.length || value.roles.length > 10 ||
      value.roles.some(role => typeof role !== 'string' || !role.trim() || role.length > 120)) {
    throw new BadRequestException('Choose at least one role');
  }
  if (value.invite !== undefined && typeof value.invite !== 'boolean') throw new BadRequestException('Invalid invite option');
  return { appId, email: address, roles: [...new Set((value.roles as string[]).map(role => role.trim()))], invite: value.invite === true };
}

function graphFailure(error: unknown, context: 'invite' | 'read' | 'write'): never {
  if (!(error instanceof GraphError)) throw error;
  if (error.status === 401 || error.status === 403) {
    throw new ServiceUnavailableException(context === 'invite'
      ? 'Microsoft Graph refused the invitation. Grant User.Invite.All to the access identity or invite the person in Entra.'
      : 'Microsoft Graph refused the request. Check the access identity’s Graph permissions.');
  }
  if (error.status === 429 || error.status >= 500) throw new ServiceUnavailableException('Microsoft Graph is temporarily unavailable. Try again.');
  throw new BadGatewayException('Microsoft Graph rejected the ' + (context === 'read' ? 'request' : 'change') + '.');
}

@Injectable()
export class AccessManagement implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();
  sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  constructor(@Inject(ACCESS_CONFIG) private readonly config: AccessConfig | null) {}

  async onModuleInit() {
    try {
      await this.pool.query('SELECT id, actor_subject, action, service_principal_id, principal_id, role_value FROM access_audit LIMIT 0');
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  private get enabled(): AccessConfig {
    if (!this.config) throw new ServiceUnavailableException('Access management is not configured in this environment');
    return this.config;
  }

  private async pages<T>(path: string) {
    const items: T[] = [];
    let next: string | undefined = path;
    for (let page = 0; next && page < 20; page++) {
      const result: Page<T> = await this.enabled.graph.request<Page<T>>('GET', next);
      items.push(...result.value);
      next = result['@odata.nextLink'];
    }
    if (next) throw new ServiceUnavailableException("Directory result exceeds the page limit");
    return items;
  }

  private async app(id: string): Promise<ManagedApp> {
    try {
      const principal = await this.enabled.graph.request<{ id: string; displayName: string; appRoles: GraphRole[] }>(
        'GET', '/servicePrincipals/' + id + '?$select=id,displayName,appRoles',
      );
      const roles = principal.appRoles
        .filter(role => role.isEnabled && role.value && role.allowedMemberTypes.includes('User'))
        .map(role => ({ id: role.id, value: role.value as string, name: role.displayName, description: role.description }))
        .sort((left, right) => left.value.localeCompare(right.value));
      return { id: principal.id, name: principal.displayName, roles };
    } catch (error) {
      if (error instanceof GraphError && error.status === 404) {
        throw new ServiceUnavailableException('A configured application was not found in Entra. Check ACCESS_APPS.');
      }
      return graphFailure(error, 'read');
    }
  }

  private async assignments(app: ManagedApp) {
    let rows: GraphAssignment[];
    try {
      rows = await this.pages<GraphAssignment>('/servicePrincipals/' + app.id + '/appRoleAssignedTo?$top=999');
    } catch (error) {
      return graphFailure(error, 'read');
    }
    const userIds = [...new Set(rows.filter(row => row.principalType === 'User').map(row => row.principalId))];
    const emails = new Map<string, string>();
    for (let start = 0; start < userIds.length; start += 1000) {
      try {
        const users = await this.enabled.graph.request<Page<GraphUser>>('POST', '/directoryObjects/getByIds', {
          ids: userIds.slice(start, start + 1000), types: ['user'],
        });
        for (const user of users.value) {
          const address = user.mail ?? user.userPrincipalName;
          if (address) emails.set(user.id, address);
        }
      } catch {
        // Email addresses are informative; the assignment list remains accurate without them.
      }
    }
    const roles = new Map(app.roles.map(role => [role.id, role.value]));
    return rows.map(row => ({
      id: row.id,
      principalId: row.principalId,
      principalType: row.principalType,
      name: row.principalDisplayName ?? row.principalId,
      email: emails.get(row.principalId) ?? null,
      role: roles.get(row.appRoleId) ?? null,
      createdAt: row.createdDateTime ?? null,
    })).sort((left, right) => left.name.localeCompare(right.name) || (left.role ?? '').localeCompare(right.role ?? ''));
  }

  async overview() {
    if (!this.config) return { enabled: false as const };
    const apps = await Promise.all(this.config.apps.map(async id => {
      const app = await this.app(id);
      return { ...app, assignments: await this.assignments(app) };
    }));
    const audit = await this.pool.query(
      `SELECT id, actor_name, action, service_principal_id, principal_name, role_value, created_at
       FROM access_audit ORDER BY created_at DESC, id DESC LIMIT 20`,
    );
    return {
      enabled: true as const,
      apps,
      recent: audit.rows.map(row => ({
        id: String(row.id), actor: row.actor_name, action: row.action, appId: row.service_principal_id,
        person: row.principal_name, role: row.role_value, at: row.created_at.toISOString(),
      })),
    };
  }

  private async findUser(address: string) {
    try {
      const result = await this.enabled.graph.request<Page<GraphUser>>('GET',
        "/users?$filter=mail eq '" + address + "' or userPrincipalName eq '" + address + "'" +
        '&$select=id,displayName,mail,userPrincipalName&$top=2');
      if (result.value.length > 1) throw new ConflictException('More than one directory account uses this email address. Assign access in Entra.');
      return result.value[0];
    } catch (error) {
      return graphFailure(error, 'read');
    }
  }

  private async heldRoles(userId: string, appId: string) {
    try {
      const rows = await this.pages<GraphAssignment>('/users/' + userId + '/appRoleAssignments?$filter=resourceId eq ' + appId);
      return new Set(rows.map(row => row.appRoleId));
    } catch (error) {
      if (error instanceof GraphError && error.status === 404) return new Set<string>();
      return graphFailure(error, 'read');
    }
  }

  private async record(actor: Actor, action: 'invited' | 'assigned' | 'removed', appId: string,
    person: { id: string; name: string }, role: string | null, detail: Record<string, unknown> = {}) {
    await this.pool.query(
      `INSERT INTO access_audit
       (actor_subject, actor_name, action, service_principal_id, principal_id, principal_name, role_value, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [actor.subject, actor.name, action, appId, person.id, person.name, role, detail],
    );
  }

  async proposalApplication() {
    const id = process.env.PROPOSALS_CLIENT_ID;
    if (!id || !uuid.test(id)) throw new ServiceUnavailableException('Proposal application unavailable');
    try {
      const result = await this.enabled.graph.request<{ id: string }>('GET',
        "/servicePrincipals(appId='" + id + "')?$select=id");
      if (!uuid.test(result.id)) throw new ServiceUnavailableException();
      return result.id;
    } catch (error) {
      return graphFailure(error, 'read');
    }
  }

  async searchPeople(term: string) {
    if (term.length < 3 || term.length > 100) throw new BadRequestException('Enter 3 to 100 characters');
    const prefix = term.replaceAll("'", "''");
    const filter = ['displayName', 'mail', 'userPrincipalName'].map(key => "startswith(" + key + ",'" + prefix + "')").join(' or ');
    try {
      const result = await this.enabled.graph.request<Page<GraphUser>>('GET',
        '/users?$filter=' + encodeURIComponent(filter) + '&$select=displayName,mail,userPrincipalName&$top=8');
      return result.value.map(user => ({ name: user.displayName, email: user.mail || user.userPrincipalName }))
        .filter(user => user.email && !user.email.includes('#EXT#'));
    } catch (error) {
      return graphFailure(error, 'read');
    }
  }

  async proposalAssignments(appId: string) {
    return this.assignments(await this.app(appId));
  }

  async assign(actor: Actor, body: unknown, scope?: { application: string; redirect: string }) {
    const config = this.enabled;
    const request = validateAssignment(body, scope ? [scope.application] : config.apps);
    const app = await this.app(request.appId);
    const wanted = request.roles.map(value => {
      const role = app.roles.find(candidate => candidate.value === value);
      if (!role) throw new BadRequestException('Unknown role ' + value + ' for ' + app.name);
      return role;
    });

    let user = await this.findUser(request.email);
    let invited = false;
    if (!user) {
      if (!request.invite) {
        throw new NotFoundException({ statusCode: 404, code: 'user-not-found', message: request.email + ' is not in your directory yet.' });
      }
      try {
        const invitation = await config.graph.request<{ invitedUser: { id: string } }>('POST', '/invitations', {
          invitedUserEmailAddress: request.email,
          inviteRedirectUrl: scope?.redirect ?? 'https://myapplications.microsoft.com',
          sendInvitationMessage: true,
        });
        user = { id: invitation.invitedUser.id, displayName: request.email, mail: request.email, userPrincipalName: null };
      } catch (error) {
        return graphFailure(error, 'invite');
      }
      invited = true;
      await this.record(actor, 'invited', app.id, { id: user.id, name: request.email }, null, { email: request.email });
    }
    const person = { id: user.id, name: user.displayName ?? request.email };
    const held = invited ? new Set<string>() : await this.heldRoles(user.id, app.id);
    const added: string[] = [];
    const unchanged: string[] = [];
    for (const role of wanted) {
      if (held.has(role.id)) {
        unchanged.push(role.value);
        continue;
      }
      for (let attempt = 0; ; attempt++) {
        try {
          await config.graph.request('POST', '/servicePrincipals/' + app.id + '/appRoleAssignedTo', {
            principalId: user.id, resourceId: app.id, appRoleId: role.id,
          });
          break;
        } catch (error) {
          const replicating = invited && error instanceof GraphError && (error.status === 400 || error.status === 404);
          if (replicating && attempt < inviteRetryDelays.length) {
            await this.sleep(inviteRetryDelays[attempt]);
            continue;
          }
          return graphFailure(error, 'write');
        }
      }
      added.push(role.value);
      await this.record(actor, 'assigned', app.id, person, role.value, { email: request.email });
    }
    return { user: { id: user.id, name: person.name, email: request.email }, appId: app.id, invited, added, unchanged };
  }

  async remove(actor: Actor, appId: string, id: string, requiredRole?: string) {
    const config = this.enabled;
    const target = appId.trim().toLowerCase();
    if ((!requiredRole && !config.apps.includes(target)) || !assignmentId.test(id)) throw new BadRequestException('Invalid access assignment');
    const app = await this.app(target);
    const assignment = (await this.assignments(app)).find(row => row.id === id);
    if (!assignment) throw new NotFoundException('Access assignment not found');
    if (requiredRole && (assignment.role !== requiredRole || assignment.principalType !== 'User')) {
      throw new ForbiddenException('Only direct viewer assignments can be removed');
    }
    if (actor.objectId && actor.objectId === assignment.principalId) {
      throw new ForbiddenException('You cannot remove your own access here. Ask another publisher or use the Entra admin center.');
    }
    try {
      await config.graph.request('DELETE', '/servicePrincipals/' + app.id + '/appRoleAssignedTo/' + id);
    } catch (error) {
      if (!(error instanceof GraphError && error.status === 404)) return graphFailure(error, 'write');
    }
    await this.record(actor, 'removed', app.id, { id: assignment.principalId, name: assignment.name }, assignment.role, {
      email: assignment.email, principalType: assignment.principalType,
    });
    return { id, removed: true };
  }
}

@Controller('api/v1/access')
export class AccessController {
  constructor(private readonly manager: AccessManagement, private readonly identity: Identity) {}

  @access('access:manage')
  @Get()
  overview() {
    return this.manager.overview();
  }

  @access('access:manage')
  @Post('assignments')
  assign(@Req() request: Request, @Body() body: unknown) {
    return this.manager.assign(this.identity.actor(request), body);
  }

  @access('access:manage')
  @Delete('assignments/:appId/:id')
  remove(@Req() request: Request, @Param('appId') appId: string, @Param('id') id: string) {
    return this.manager.remove(this.identity.actor(request), appId, id);
  }
}
