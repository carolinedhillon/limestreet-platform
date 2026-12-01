import { createHash, randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';

const callbackPath = '/api/auth/callback';
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);
const loginSeconds = 300;
const sessionSeconds = 3600;

function cookieValue(request, name) {
  const entries = (request.headers.cookie ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(name + '='));
  const value = entries.length === 1 ? entries[0].slice(name.length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

function chooseRole(roles) {
  if (!Array.isArray(roles)) return null;
  if (roles.includes('business_editor')) return 'editor';
  return roles.includes('business_reader') ? 'reader' : null;
}

async function configureProvider(secure) {
  const { OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET } = process.env;
  if (!OIDC_ISSUER || !OIDC_CLIENT_ID || !OIDC_CLIENT_SECRET) throw new Error('Configure the Business app OIDC client.');
  const issuer = new URL(OIDC_ISSUER);
  const localIssuer = !secure && issuer.protocol === 'http:' && loopback.has(issuer.hostname);
  function checkUrl(url) {
    if (url.username || url.password || url.hash ||
        (url.protocol !== 'https:' && !(localIssuer && url.origin === issuer.origin))) {
      throw new Error('OIDC endpoints must use HTTPS or the configured loopback issuer.');
    }
  }
  checkUrl(issuer);
  if (issuer.search) throw new Error('The OIDC issuer cannot have a query string.');
  const execute = [oidc.enableNonRepudiationChecks];
  if (localIssuer) execute.push(oidc.allowInsecureRequests);
  const provider = await oidc.discovery(issuer, OIDC_CLIENT_ID, {}, oidc.ClientSecretBasic(OIDC_CLIENT_SECRET), {
    execute, timeout: 5,
    [oidc.customFetch](url, options) {
      checkUrl(new URL(url));
      return fetch(url, { ...options, redirect: 'error' });
    },
  });
  const server = provider.serverMetadata();
  for (const endpoint of [server.authorization_endpoint, server.token_endpoint, server.jwks_uri]) {
    if (!endpoint) throw new Error('The OIDC issuer must advertise authorization, token, and signing key endpoints.');
    checkUrl(new URL(endpoint));
  }
  return provider;
}

export async function createIdentity(pool, origin) {
  const mode = process.env.AUTH_MODE ?? 'local';
  if (mode === 'local') return { mode, status: async () => ({ mode, signedIn: true, role: 'editor' }) };
  if (mode !== 'oidc') throw new Error('Set AUTH_MODE to local or oidc.');
  const secure = origin.protocol === 'https:';
  const provider = await configureProvider(secure);
  await pool.query('SELECT digest FROM business_sessions LIMIT 0');
  const rolesClaim = process.env.OIDC_ROLES_CLAIM ?? 'roles';
  const prefix = secure ? '__Host-lsb_' : 'lsb_';
  const cookiePort = origin.port || (secure ? '443' : '80');
  const loginCookie = prefix + 'login_' + cookiePort;
  const sessionCookie = prefix + 'session_' + cookiePort;
  const callback = new URL(callbackPath, origin);

  function cookie(name, value, seconds) {
    const attributes = secure ? 'Path=/; Secure' : 'Path=/api';
    return name + '=' + value + '; Max-Age=' + seconds + '; ' + attributes + '; HttpOnly; SameSite=Lax';
  }

  async function issue(kind, data, seconds) {
    const token = randomBytes(32).toString('base64url');
    await pool.query(
      'INSERT INTO business_sessions (digest, kind, data, expires_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4))',
      [digest(token), kind, data, seconds],
    );
    return token;
  }

  async function revoke(request, name, kind) {
    const token = cookieValue(request, name);
    if (token) await pool.query('DELETE FROM business_sessions WHERE digest = $1 AND kind = $2', [digest(token), kind]);
  }

  return {
    mode,
    async status(request) {
      const token = cookieValue(request, sessionCookie);
      if (!token) return { mode, signedIn: false, role: null };
      const { rows } = await pool.query(
        "SELECT data FROM business_sessions WHERE digest = $1 AND kind = 'member' AND expires_at > now()",
        [digest(token)],
      );
      return { mode, signedIn: rows.length !== 0, role: rows[0]?.data.role ?? null };
    },
    async signIn(request, response) {
      await revoke(request, loginCookie, 'login');
      await pool.query('DELETE FROM business_sessions WHERE expires_at <= now()');
      const login = { state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier() };
      const redirect = oidc.buildAuthorizationUrl(provider, {
        redirect_uri: callback.href, scope: 'openid', state: login.state, nonce: login.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(login.verifier), code_challenge_method: 'S256',
      });
      const token = await issue('login', login, loginSeconds);
      response.writeHead(302, { Location: redirect.href, 'Set-Cookie': cookie(loginCookie, token, loginSeconds) }).end();
    },
    async finishSignIn(request, response) {
      const token = cookieValue(request, loginCookie);
      if (!token) return false;
      const { rows } = await pool.query(
        "DELETE FROM business_sessions WHERE digest = $1 AND kind = 'login' AND expires_at > now() RETURNING data",
        [digest(token)],
      );
      response.setHeader('Set-Cookie', cookie(loginCookie, '', 0));
      if (!rows.length) return false;
      const login = rows[0].data;
      const callbackUrl = new URL(callback);
      callbackUrl.search = request.url.slice(callbackPath.length);
      let claims;
      try {
        const result = await oidc.authorizationCodeGrant(provider, callbackUrl, {
          expectedState: login.state, expectedNonce: login.nonce, pkceCodeVerifier: login.verifier,
        });
        claims = result.claims();
      } catch {
        return false;
      }
      if (typeof claims?.sub !== 'string' || !claims.sub) return false;
      await revoke(request, sessionCookie, 'member');
      const member = await issue('member', { role: chooseRole(claims[rolesClaim]) }, sessionSeconds);
      response.writeHead(303, { Location: '/', 'Set-Cookie': [
        cookie(loginCookie, '', 0), cookie(sessionCookie, member, sessionSeconds),
      ] }).end();
      return true;
    },
    async signOut(request, response) {
      await revoke(request, loginCookie, 'login');
      await revoke(request, sessionCookie, 'member');
      response.writeHead(204, { 'Set-Cookie': [cookie(loginCookie, '', 0), cookie(sessionCookie, '', 0)] }).end();
    },
  };
}
