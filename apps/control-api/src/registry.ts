import { BadRequestException, ConflictException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createPool } from './database';

const registryProbe = 'SELECT id, name, profile FROM applications LIMIT 0';
const profiles = ['experience', 'business', 'intelligent'] as const;
type Profile = typeof profiles[number];
type AppRecord = { id: string; name: string; profile: Profile };

function isProfile(value: unknown): value is Profile {
  return profiles.some(profile => profile === value);
}

export function validateRegistration(body: unknown): AppRecord {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Invalid body');
  }
  const { id, name, profile } = body as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id) ||
      typeof name !== 'string' || !name.trim() || name.length > 120 ||
      name.includes('\u0000') || !isProfile(profile)) {
    throw new BadRequestException('Invalid id, name or profile');
  }
  return { id, name: name.trim(), profile };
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
    const result = await this.pool.query<AppRecord>('SELECT id, name, profile FROM applications ORDER BY id');
    return result.rows;
  }

  async create(app: AppRecord) {
    const { rows } = await this.pool.query<AppRecord>(
      'INSERT INTO applications (id, name, profile) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id, name, profile',
      [app.id, app.name, app.profile],
    );
    if (!rows.length) throw new ConflictException('Application exists');
    return rows[0];
  }
}
