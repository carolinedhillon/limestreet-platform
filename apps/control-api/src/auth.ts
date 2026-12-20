import {
  BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable,
  INestApplication, OnModuleDestroy, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import pgSession from 'connect-pg-simple';
import type { Request, Response } from 'express';
import session from 'express-session';
import * as oidc from 'openid-client';
import type { Pool } from 'pg';
import { createPool } from './database';
import { loopback, readHubOrigins, resolveHubOrigin } from './hub-origins';
export { loopback } from './hub-origins';

type Permission =
  'catalogue:read' | 'catalogue:register' | 'release:publish' |
  'connector:manage' | 'execution:submit' | 'execution:worker' | 'execution:audit' |
  'agent:manage' | 'ai:use' | 'ai:manage' | 'marketplace:manage' | 'external:manage' | 'access:manage' |
  'business:read' | 'business:write';
type Access = Permission | 'public' | 'proposal-session' | 'proposal-admin';
type ReturnView = 'progress' | 'releases' | 'testing' | 'operations' | 'architecture' | 'drive' | 'logos' | 'access';
type PendingLogin = {
  state: string; nonce: string; verifier: string; origin: string; expiresAt: number;
  progress?: boolean; view?: ReturnView; returnTo?: string;
};
type Member = {
  proposalRoles?: string[];
  permissions: Permission[]; origin: string; expiresAt: number;
  displayName?: string; subject?: string; objectId?: string;
};
/** The signed-in person recorded against audited changes. */
export type Actor = { subject: string; name: string; objectId?: string };

declare module 'express-session' {
  interface SessionData {
    login?: PendingLogin;
    member?: Member;
    localSignedOut?: boolean;
  }
}

function isReturnView(view: unknown): view is ReturnView {
  return view === 'progress' || view === 'releases' || view === 'testing' || view === 'operations' || view === 'architecture' || view === 'drive' || view === 'logos' || view === 'access';
}

function returnPath(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') ||
      value.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(value)) {
    throw new BadRequestException('Return path must be a same-origin path');
  }
  const url = new URL(value, 'http://local.invalid');
  if (url.origin !== 'http://local.invalid' || url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    throw new BadRequestException('Return path must be a same-origin app path');
  }
  return url.pathname + url.search + url.hash;
}

const policy = Symbol('route-access');
export const access = (rule: Access) => SetMetadata(policy, rule);
const cataloguePolicy = Symbol('catalogue-token');
/** Lets the deployed Control API accept the server-to-server catalogue token on this route. */
export const catalogueToken = () => SetMetadata(cataloguePolicy, true);
const permissions: Permission[] = [
  'catalogue:read', 'catalogue:register', 'release:publish',
  'connector:manage', 'execution:submit', 'execution:worker', 'execution:audit',
  'agent:manage', 'ai:use', 'ai:manage', 'marketplace:manage', 'external:manage', 'access:manage',
  'business:read', 'business:write',
];
const lifetime = 60 * 60 * 1_000;
const callbackPath = '/api/v1/auth/callback';

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

function readCatalogueToken() {
  const token = process.env.CATALOGUE_API_TOKEN;
  if (!token) return undefined;
  if (token.length < 32) throw new Error('CATALOGUE_API_TOKEN must contain at least 32 characters');
  return digest(token);
}

function readUrl(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Configure ' + name + ' for OIDC');
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback.has(url.hostname)))) {
    throw new Error(name + ' must be an HTTPS URL or an HTTP loopback URL');
  }
  return url;
}

function sessionOperation(operation: (done: (error?: unknown) => void) => void) {
  return new Promise<void>((resolve, reject) => operation(error => error ? reject(error) : resolve()));
}

function rolePermissions(roles: unknown): Permission[] {
  if (!Array.isArray(roles)) return [];
  const granted: Permission[] = [];
  if (roles.includes('reader') || roles.includes('registrar') || roles.includes('publisher')) granted.push('catalogue:read');
  if (roles.includes('registrar')) granted.push('catalogue:register');
  if (roles.includes('publisher')) {
    granted.push('release:publish');
    granted.push('connector:manage');
    granted.push('execution:submit');
    granted.push('execution:audit');
    granted.push('agent:manage');
    granted.push('ai:use');
    granted.push('ai:manage');
    granted.push('marketplace:manage');
    granted.push('external:manage');
    granted.push('access:manage');
  }
  if (roles.includes('business_reader') || roles.includes('business_editor')) granted.push('business:read');
  if (roles.includes('business_editor')) granted.push('business:write');
  if (roles.includes('worker')) granted.push('execution:worker');
  return granted;
}

@Injectable()
export class Identity implements OnModuleDestroy {
  private readonly local = process.env.AUTH_MODE === 'local';
  private readonly rolesClaim = process.env.OIDC_ROLES_CLAIM ?? 'limestreet_roles';
  private proposalProvider?: oidc.Configuration;
  private provider?: oidc.Configuration;
  private origins?: URL[];
  private pool?: Pool;
  private store?: InstanceType<ReturnType<typeof pgSession>>;
  private cookieName = 'ls_session';
  private readonly catalogueToken = readCatalogueToken();

  /** Returns undefined when no bearer credential was sent, otherwise whether it matches the catalogue token. */
  catalogueClient(request: Request) {
    const header = request.get('authorization');
    if (!header) return undefined;
    const match = /^Bearer (\S+)$/.exec(header);
    return !!this.catalogueToken && !!match && timingSafeEqual(digest(match[1]), this.catalogueToken);
  }

  async configure(app: INestApplication) {
    app.use((_request: Request, response: Response, next: () => void) => {
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Referrer-Policy', 'no-referrer');
      next();
    });
    if (this.local) {
      if (process.env.NODE_ENV === 'production') throw new Error('Local authentication is disabled in production');
      app.use(session({
        name: this.cookieName,
        secret: randomBytes(32).toString('hex'),
        resave: false,
        saveUninitialized: false,
        cookie: { httpOnly: true, sameSite: 'lax', secure: false, maxAge: lifetime, path: '/' },
      }));
      return;
    }
    if (process.env.AUTH_MODE && process.env.AUTH_MODE !== 'oidc') throw new Error('Invalid AUTH_MODE');
    const issuer = readUrl('OIDC_ISSUER');
    const origins = readHubOrigins();
    const { OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, SESSION_SECRET } = process.env;
    if (!OIDC_CLIENT_ID || !OIDC_CLIENT_SECRET || !SESSION_SECRET || SESSION_SECRET.length < 32) {
      throw new Error('Configure the OIDC client and a session secret of at least 32 characters');
    }
    const secure = origins[0].protocol === 'https:';
    if (secure !== origins.every(origin => origin.protocol === 'https:')) {
      throw new Error('Hub origins must use the same protocol');
    }
    if (secure && issuer.protocol !== 'https:') throw new Error('An HTTPS Hub requires an HTTPS issuer');
    const execute = [oidc.enableNonRepudiationChecks];
    if (issuer.protocol === 'http:') execute.push(oidc.allowInsecureRequests);
    this.provider = await oidc.discovery(
      issuer, OIDC_CLIENT_ID, {}, oidc.ClientSecretBasic(OIDC_CLIENT_SECRET), { execute },
    );
    const { PROPOSALS_CLIENT_ID: id, PROPOSALS_CLIENT_SECRET: secret } = process.env;
    if (id || secret) {
      if (!id || !secret || id === OIDC_CLIENT_ID) throw new Error('Configure a distinct Proposals OIDC client');
      this.proposalProvider = await oidc.discovery(issuer, id, {}, oidc.ClientSecretBasic(secret), { execute });
    }
    this.origins = origins;
    const server = this.provider.serverMetadata();
    if (!server.authorization_endpoint || !server.token_endpoint || !server.jwks_uri) {
      throw new Error('The OIDC issuer must advertise authorization, token and signing key endpoints');
    }
    for (const value of [server.authorization_endpoint, server.token_endpoint, server.jwks_uri]) {
      const endpoint = new URL(value);
      if (endpoint.protocol !== 'https:' &&
          !(issuer.protocol === 'http:' && endpoint.protocol === 'http:' && loopback.has(endpoint.hostname))) {
        throw new Error('OIDC endpoints must use HTTPS or HTTP loopback with a local issuer');
      }
    }

    this.pool = createPool();
    const store = new (pgSession(session))({
      pool: this.pool, tableName: 'oidc_sessions', disableTouch: true,
    });
    this.store = store;
    if (secure) {
      app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
      this.cookieName = '__Host-ls_session';
    }
    app.use(session({
      name: this.cookieName,
      store,
      secret: SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'lax', secure, maxAge: lifetime, path: '/' },
    }));
  }

  async onModuleDestroy() {
    await this.store?.close();
    await this.pool?.end();
  }

  get mode() {
    return this.local ? 'local' : 'oidc';
  }

  status(request: Request) {
    const member = request.session?.member;
    const signedIn = !!member && member.expiresAt > Date.now() &&
      (this.local || member.origin === this.requestOrigin(request).origin);
    return {
      mode: this.mode,
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'local',
      signedIn: this.local ? !request.session?.localSignedOut : signedIn,
      permissions: this.local ? (request.session?.localSignedOut ? [] : permissions) : signedIn ? member.permissions : [],
      ...(signedIn && member.displayName ? { displayName: member.displayName } : {}),
    };
  }

  actor(request: Request): Actor {
    if (this.local) return { subject: 'local-development', name: 'Local development' };
    const member = request.session?.member;
    if (!member?.subject || member.expiresAt <= Date.now() ||
        member.origin !== this.requestOrigin(request).origin) {
      throw new UnauthorizedException('Sign in to continue');
    }
    return {
      subject: member.subject,
      name: member.displayName ?? member.subject,
      ...(member.objectId ? { objectId: member.objectId } : {}),
    };
  }

  hubOrigin(request: Request) {
    const origin = request.get('origin');
    if (this.local) return origin;
    this.checkOrigin(request);
    return this.requestOrigin(request).origin;
  }

  checkOrigin(request: Request) {
    if (this.origins && request.get('origin') !== this.requestOrigin(request).origin) {
      throw new ForbiddenException('Invalid request origin');
    }
  }

  async signIn(request: Request, response: Response) {
    const returnTo = returnPath(request.query.returnTo);
    if (this.local) {
      await sessionOperation(done => request.session.destroy(done));
      response.clearCookie(this.cookieName, { httpOnly: true, sameSite: 'lax', secure: false, path: '/' });
      const view = request.query.view;
      response.redirect(returnTo ?? (isReturnView(view) ? '/' + view : '/catalogue'));
      return;
    }
    if (!this.provider || !this.origins) throw new BadRequestException('OIDC is unavailable');
    const origin = this.requestOrigin(request);
    const proposals = returnTo?.split('/')[1] === 'proposals';
    const provider = proposals ? this.proposalProvider : this.provider;
    if (!provider) throw new ForbiddenException('Proposal sign-in is unavailable');
    const verifier = oidc.randomPKCECodeVerifier();
    const view = request.query.view;
    const login: PendingLogin = {
      state: oidc.randomState(), nonce: oidc.randomNonce(), verifier, origin: origin.origin,
      expiresAt: Date.now() + 300_000,
      view: isReturnView(view) ? view : undefined,
      returnTo,
    };
    const supportedScopes = provider.serverMetadata().scopes_supported;
    const scope = !supportedScopes || supportedScopes.includes('profile') ? 'openid profile' : 'openid';
    const url = oidc.buildAuthorizationUrl(provider, {
      redirect_uri: new URL(callbackPath, origin).href,
      scope,
      state: login.state,
      nonce: login.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
    });
    request.session.login = login;
    await sessionOperation(done => request.session.save(done));
    response.redirect(url.href);
  }

  async callback(request: Request, response: Response) {
    const login = request.session?.login;
    if (!this.provider || !this.origins || !login || login.expiresAt <= Date.now()) {
      throw new UnauthorizedException('Sign-in has expired. Start again from the Hub.');
    }
    const origin = this.requestOrigin(request);
    if (login.origin !== origin.origin) {
      throw new UnauthorizedException('Sign-in host changed. Start again from the Hub.');
    }
    const url = new URL(callbackPath, origin);
    url.search = request.originalUrl.split('?', 2)[1] ?? '';
    delete request.session.login;
    await sessionOperation(done => request.session.save(done));
    const proposals = login.returnTo?.split('/')[1] === 'proposals';
    const provider = proposals ? this.proposalProvider : this.provider;
    if (!provider) throw new UnauthorizedException();
    let claims;
    try {
      const result = await oidc.authorizationCodeGrant(provider, url, {
        expectedState: login.state, expectedNonce: login.nonce, pkceCodeVerifier: login.verifier,
      });
      claims = result.claims();
    } catch {
      throw new UnauthorizedException('Could not verify sign-in. Start again from the Hub.');
    }
    if (!claims?.sub) throw new UnauthorizedException('Sign-in returned no identity');
    const displayName = typeof claims.name === 'string' ? claims.name.trim() : '';
    const objectId = typeof claims.oid === 'string' ? claims.oid : undefined;
    await sessionOperation(done => request.session.regenerate(done));
    request.session.member = {
      permissions: proposals ? [] : rolePermissions(claims[this.rolesClaim]),
      ...(proposals ? { proposalRoles: Array.isArray(claims.roles)
        ? claims.roles.filter((role): role is string => typeof role === 'string') : [] } : {}),
      origin: origin.origin,
      expiresAt: Date.now() + lifetime,
      ...(displayName ? { displayName } : {}),
      subject: claims.sub,
      ...(objectId ? { objectId } : {}),
    };
    await sessionOperation(done => request.session.save(done));
    const view = login.view ?? (login.progress ? 'progress' : undefined);
    response.redirect(login.returnTo ?? (isReturnView(view) ? '/' + view : '/catalogue'));
  }

  async signOut(request: Request, response: Response) {
    if (this.local) {
      if (request.get('origin') !== `${request.protocol}://${request.get('host')}`) {
        throw new ForbiddenException('Invalid request origin');
      }
      request.session.localSignedOut = true;
      await sessionOperation(done => request.session.save(done));
      response.status(204).end();
      return;
    }
    this.checkOrigin(request);
    if (request.session) await sessionOperation(done => request.session.destroy(done));
    response.clearCookie(this.cookieName, {
      httpOnly: true, sameSite: 'lax', secure: this.origins?.[0].protocol === 'https:', path: '/',
    });
    response.status(204).end();
  }

  private requestOrigin(request: Request) {
    const forwardedHost = request.get('x-forwarded-host')?.split(',', 1)[0].trim();
    const protocol = request.get('x-forwarded-proto')?.split(',', 1)[0].trim() || request.protocol;
    const origin = resolveHubOrigin(this.origins ?? [], protocol, forwardedHost || request.get('host'));
    if (!origin) throw new ForbiddenException('Invalid Hub host');
    return origin;
  }
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly identity: Identity) {}

  canActivate(context: ExecutionContext) {
    const rule = this.reflector.get<Access>(policy, context.getHandler());
    if (rule === 'public') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (this.reflector.get<boolean>(cataloguePolicy, context.getHandler())) {
      const client = this.identity.catalogueClient(request);
      if (client === false) throw new UnauthorizedException('Invalid catalogue token');
      if (client) return true;
    }
    const status = this.identity.status(request);
    if (!status.signedIn) throw new UnauthorizedException('Sign in to continue');
    if (rule === 'proposal-admin') {
      if (this.identity.mode !== 'local' && !request.session.member?.proposalRoles?.includes('Proposals.Admin')) {
        throw new ForbiddenException('Proposal administrator required');
      }
      if (request.method !== 'GET') this.identity.checkOrigin(request);
      return true;
    }
    if (rule === 'proposal-session') {
      if (request.method !== 'GET') throw new ForbiddenException();
      if (this.identity.mode !== 'local' && !request.session.member?.proposalRoles) throw new UnauthorizedException();
      return true;
    }
    if (!rule || !status.permissions.includes(rule)) throw new ForbiddenException('Permission required');
    if (request.method !== 'GET' && request.method !== 'HEAD') this.identity.checkOrigin(request);
    return true;
  }
}
