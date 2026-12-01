import { sign } from 'node:crypto';

const apiVersion = '2026-03-10';

export class HttpFailure extends Error {
  constructor(service, status) {
    super(service + ' returned HTTP ' + status);
    this.status = status;
  }
}

export function jsonClient(origin, service, headers = {}) {
  return async (path, method = 'GET', body) => {
    let response;
    try {
      response = await fetch(new URL(path, origin), {
        method, redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { accept: 'application/json', ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error(service + ' request failed or timed out');
    }
    if (!response.ok) throw new HttpFailure(service, response.status);
    return response.json();
  };
}

function appJwt(clientId, privateKey) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const message = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iss: clientId, iat: now - 60, exp: now + 540 });
  return message + '.' + sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url');
}

export async function installationClient(origin, clientId, installationId, privateKey) {
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': apiVersion };
  const requestToken = jsonClient(origin, 'GitHub App token exchange', {
    ...headers, authorization: 'Bearer ' + appJwt(clientId, privateKey),
  });
  const { token } = await requestToken('/app/installations/' + installationId + '/access_tokens', 'POST', {});
  if (typeof token !== 'string' || !/^[a-zA-Z0-9_.-]+$/.test(token)) throw new Error('GitHub App returned an invalid installation token');
  return jsonClient(origin, 'GitHub', { ...headers, authorization: 'Bearer ' + token });
}
