import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';

export const clientId = 'limestreet-test';

export async function startProvider({ callbackPath = '/api/v1/auth/callback', tls } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture-key', alg: 'RS256', use: 'sig' };
  const codes = new Map();
  let issuer;
  let defaultRole = 'reader';
  async function handle(request, response) {
    const url = new URL(request.url, issuer);
    function json(body, status = 200) {
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    }
    if (url.pathname === '/.well-known/openid-configuration') {
      json({
        issuer,
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/jwks',
        response_types_supported: ['code'],
        scopes_supported: ['openid', 'profile'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic'],
        code_challenge_methods_supported: ['S256'],
      });
    } else if (url.pathname === '/jwks') {
      json({ keys: [jwk] });
    } else if (url.pathname === '/authorize') {
      const query = url.searchParams;
      const code = randomUUID();
      const role = query.get('fixture_role') ?? defaultRole;
      const target = new URL(query.get('redirect_uri'));
      if (!['127.0.0.1', 'localhost'].includes(target.hostname) || target.pathname !== callbackPath) {
        json({ error: 'invalid_redirect_uri' }, 400);
        return;
      }
      codes.set(code, {
        nonce: query.get('nonce'),
        challenge: query.get('code_challenge'),
        redirectUri: target.href,
        role,
        scope: query.get('scope'),
      });
      target.searchParams.set('code', code);
      target.searchParams.set('state', query.get('state'));
      response.writeHead(302, { location: target.href }).end();
    } else if (url.pathname === '/token') {
      let body = '';
      for await (const chunk of request) body += chunk;
      const query = new URLSearchParams(body);
      const code = query.get('code');
      const grant = codes.get(code);
      codes.delete(code);
      const verifier = query.get('code_verifier') ?? '';
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      if (!grant || challenge !== grant.challenge || query.get('redirect_uri') !== grant.redirectUri) {
        json({ error: 'invalid_grant' }, 400);
        return;
      }

      const now = Math.floor(Date.now() / 1000);
      const claims = {
        iss: grant.role === 'wrong-issuer' ? issuer + '/another-tenant' : issuer,
        sub: 'fixture-user',
        ...(grant.scope?.split(' ').includes('profile') ? { name: ' Morgan Lee ' } : {}),
        aud: grant.role === 'wrong-audience' ? 'another-client' : clientId,
        nonce: grant.role === 'wrong-nonce' ? 'wrong-nonce' : grant.nonce,
        exp: now + (grant.role === 'expired' ? -3600 : 300),
        iat: now,
        roles: grant.role === 'no-role' ? [] : [grant.role],
        limestreet_roles: ['registrar'],
      };
      const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
      const input = encode({ alg: 'RS256', kid: jwk.kid }) + '.' + encode(claims);
      const signature = sign('sha256', Buffer.from(input), privateKey);
      if (grant.role === 'bad-signature') signature[0] ^= 1;
      json({
        access_token: 'fixture-access-token',
        token_type: 'Bearer',
        id_token: input + '.' + signature.toString('base64url'),
      });
    } else {
      json({ error: 'not_found' }, 404);
    }
  }
  const server = tls ? createHttpsServer(tls, handle) : createHttpServer(handle);
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  issuer = (tls ? 'https' : 'http') + '://127.0.0.1:' + server.address().port;
  return {
    issuer,
    setRole(role) { defaultRole = role; },
    close: () => new Promise(resolve => server.close(resolve)),
  };
}
