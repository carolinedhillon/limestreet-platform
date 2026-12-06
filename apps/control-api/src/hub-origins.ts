export type HubOrigin = URL;
export const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

function readOrigin(value: string, name: string): HubOrigin {
  const origin = new URL(value);
  if (origin.pathname !== '/' || origin.username || origin.password || origin.search || origin.hash ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && loopback.has(origin.hostname)))) {
    throw new Error(name + ' must contain only an HTTPS origin or an HTTP loopback origin');
  }
  return origin;
}

export function readHubOrigins(environment = process.env): HubOrigin[] {
  const primary = environment.HUB_ORIGIN;
  if (!primary) throw new Error('Configure HUB_ORIGIN for OIDC');
  const additional = (environment.HUB_ADDITIONAL_ORIGINS ?? '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
  const origins = [readOrigin(primary, 'HUB_ORIGIN'),
    ...additional.map((value, index) => readOrigin(value, `HUB_ADDITIONAL_ORIGINS entry ${index + 1}`))];
  const unique = [...new Map(origins.map(origin => [origin.origin, origin])).values()];
  if (unique.length !== origins.length) throw new Error('Hub origins must be unique');
  if (environment.NODE_ENV === 'production' && unique.some(origin => origin.protocol !== 'https:')) {
    throw new Error('Production requires HTTPS Hub origins');
  }
  return unique;
}

export function resolveHubOrigin(
  origins: readonly HubOrigin[], protocol: string, host: string | undefined,
): HubOrigin | undefined {
  if (!host) return undefined;
  const normalizedProtocol = protocol.endsWith(':') ? protocol : protocol + ':';
  return origins.find(origin => origin.protocol === normalizedProtocol && origin.host === host.toLowerCase());
}
