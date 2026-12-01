import { BadRequestException, ConflictException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createPool } from './database';

const fields = 'id, name, profile, repository_url AS "repositoryUrl"';
const registryProbe = 'SELECT ' + fields + ' FROM applications LIMIT 0';
const profiles = ['experience', 'business', 'intelligent'] as const;
type Profile = typeof profiles[number];
type AppRecord = { id: string; name: string; profile: Profile; repositoryUrl?: string };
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

function isProfile(value: unknown): value is Profile {
  return profiles.some(profile => profile === value);
}

export function validateRegistration(body: unknown): AppRecord {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Invalid body');
  }
  const { id, name, profile, repositoryUrl } = body as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id) ||
      typeof name !== 'string' || !name.trim() || name.length > 120 ||
      name.includes('\u0000') || !isProfile(profile)) {
    throw new BadRequestException('Invalid id, name or profile');
  }
  const record = { id, name: name.trim(), profile };
  return repositoryUrl === undefined ? record : { ...record, repositoryUrl: validateRepositoryUrl(repositoryUrl) };
}

@Injectable()
export class Registry implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();
  private readonly logger = new Logger(Registry.name);

  constructor() {
    this.pool.on('error', error => this.logger.error(error.message));
  }

  async onModuleInit() {
    try {
      await this.pool.query(registryProbe);
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async check() {
    try {
      const query = { text: registryProbe, query_timeout: 1500 };
      await this.pool.query(query);
      return 'healthy' as const;
    } catch {
      return 'unavailable' as const;
    }
  }

  async list() {
    const result = await this.pool.query<AppRow>('SELECT ' + fields + ' FROM applications ORDER BY id');
    return result.rows.map(toRecord);
  }

  async create(app: AppRecord) {
    const { rows } = await this.pool.query<AppRow>(
      'INSERT INTO applications (id, name, profile, repository_url) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING RETURNING ' + fields,
      [app.id, app.name, app.profile, app.repositoryUrl ?? null],
    );
    if (!rows.length) throw new ConflictException('Application exists');
    return toRecord(rows[0]);
  }
}
