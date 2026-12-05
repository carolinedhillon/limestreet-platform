import {
  BadGatewayException, BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit,
} from '@nestjs/common';
import { loopback } from './auth';
import { createPool } from './database';

const fields = 'id, name, kind, backend, repository_url AS "repositoryUrl"';
const registryProbe = 'SELECT ' + fields + ' FROM applications LIMIT 0';
const legacyProfiles = { experience: false, business: true, intelligent: true } as const;
type Kind = 'page' | 'application';
type AppRecord = { id: string; name: string; kind: Kind; backend: boolean; repositoryUrl?: string };
type AppRow = Omit<AppRecord, 'repositoryUrl'> & { repositoryUrl: string | null };

function toRecord({ repositoryUrl, ...record }: AppRow): AppRecord {
  return repositoryUrl === null ? record : { ...record, repositoryUrl };
}

function validateRepositoryUrl(value: unknown): string {
  if (typeof value === 'string' && value.length <= 2048) {
    const url = URL.parse(value);
    if (url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname !== '/') {
      return url.href;
    }
  }
  throw new BadRequestException('Invalid repository URL');
}

// Older shared catalogues still send the retired profile field.
function readBackend(backend: unknown, profile: unknown): boolean | undefined {
  if (typeof backend === 'boolean') return backend;
  if (backend !== undefined) throw new BadRequestException('Invalid id, name or kind');
  if (typeof profile === 'string' && Object.hasOwn(legacyProfiles, profile)) {
    return legacyProfiles[profile as keyof typeof legacyProfiles];
  }
  return undefined;
}

// Only applications have a backend, so a missing kind is derived from it for older catalogues.
function readKind(kind: unknown, backend: boolean | undefined): Kind | undefined {
  if (kind === undefined) return backend === undefined ? undefined : backend ? 'application' : 'page';
  if (kind !== 'page' && kind !== 'application') return undefined;
  return backend === undefined || backend === (kind === 'application') ? kind : undefined;
}

export function validateRegistration(body: unknown): AppRecord {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Invalid body');
  }
  const { id, name, kind: requestedKind, backend: requestedBackend, profile, repositoryUrl } = body as Record<string, unknown>;
  const kind = readKind(requestedKind, readBackend(requestedBackend, profile));
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id) ||
      typeof name !== 'string' || !name.trim() || name.length > 120 ||
      name.includes('\u0000') || kind === undefined) {
    throw new BadRequestException('Invalid id, name or kind');
  }
  const record = { id, name: name.trim(), kind, backend: kind === 'application' };
  return repositoryUrl === undefined ? record : { ...record, repositoryUrl: validateRepositoryUrl(repositoryUrl) };
}

export function validateAppId(id: unknown): string {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id)) throw new BadRequestException('Invalid id');
  return id;
}

type Upstream = { apps: URL; token: string };

export function readUpstream(env: NodeJS.ProcessEnv = process.env): Upstream | undefined {
  const { CATALOGUE_UPSTREAM: origin, CATALOGUE_UPSTREAM_TOKEN: token } = env;
  if (!origin && !token) return undefined;
  if (!origin || !token) throw new Error('Configure both CATALOGUE_UPSTREAM and CATALOGUE_UPSTREAM_TOKEN');
  const url = URL.parse(origin);
  if (!url || url.pathname !== '/' || url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback.has(url.hostname)))) {
    throw new Error('CATALOGUE_UPSTREAM must be an HTTPS origin or an HTTP loopback origin');
  }
  return { apps: new URL('/api/v1/apps', url), token };
}

@Injectable()
export class Registry implements OnModuleInit, OnModuleDestroy {
  private readonly upstream = readUpstream();
  private readonly pool = this.upstream ? undefined : createPool();
  private readonly logger = new Logger(Registry.name);

  constructor() {
    this.pool?.on('error', error => this.logger.error(error.message));
    if (this.upstream) this.logger.log('Using the shared catalogue at ' + this.upstream.apps.origin);
  }

  async onModuleInit() {
    if (!this.pool) return;
    try {
      await this.pool.query(registryProbe);
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool?.end();
  }

  async check() {
    try {
      if (this.pool) {
        const query = { text: registryProbe, query_timeout: 1500 };
        await this.pool.query(query);
      } else await this.remote('GET', undefined, 1500);
      return 'healthy' as const;
    } catch {
      return 'unavailable' as const;
    }
  }

  async list() {
    if (!this.pool) {
      const apps = await this.remote('GET');
      if (!Array.isArray(apps)) throw new BadGatewayException('The shared catalogue returned an invalid response');
      return apps.map(app => this.fromUpstream(app));
    }
    const result = await this.pool.query<AppRow>('SELECT ' + fields + ' FROM applications ORDER BY id');
    return result.rows.map(toRecord);
  }

  async create(app: AppRecord) {
    if (!this.pool) return this.fromUpstream(await this.remote('POST', app));
    const { rows } = await this.pool.query<AppRow>(
      'INSERT INTO applications (id, name, kind, backend, repository_url) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING RETURNING ' + fields,
      [app.id, app.name, app.kind, app.backend, app.repositoryUrl ?? null],
    );
    if (!rows.length) throw new ConflictException('Application exists');
    return toRecord(rows[0]);
  }

  async remove(id: string) {
    if (!this.pool) {
      await this.remote('DELETE', undefined, 10_000, id);
      return;
    }
    const { rowCount } = await this.pool.query('DELETE FROM applications WHERE id = $1', [id]);
    if (!rowCount) throw new NotFoundException('Application not found');
  }

  private fromUpstream(app: unknown) {
    try {
      return validateRegistration(app);
    } catch {
      throw new BadGatewayException('The shared catalogue returned an invalid response');
    }
  }

  private async remote(method: 'GET' | 'POST' | 'DELETE', body?: AppRecord, timeout = 10_000, id?: string): Promise<unknown> {
    const { apps, token } = this.upstream!;
    const url = id ? new URL(apps.pathname + '/' + encodeURIComponent(id), apps) : apps;
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: { accept: 'application/json', authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new BadGatewayException('The shared catalogue is unavailable');
    }
    if (response.status === 409) throw new ConflictException('Application exists');
    if (response.status === 400) throw new BadRequestException('Invalid id, name or kind');
    if (response.status === 404 && method === 'DELETE') throw new NotFoundException('Application not found');
    if (!response.ok) throw new BadGatewayException('The shared catalogue is unavailable');
    if (method === 'DELETE') return undefined;
    return response.json().catch(() => {
      throw new BadGatewayException('The shared catalogue returned an invalid response');
    });
  }
}
