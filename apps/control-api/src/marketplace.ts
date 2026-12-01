import { createHash } from 'node:crypto';
import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Injectable,
  OnModuleDestroy, OnModuleInit, Param, Post,
} from '@nestjs/common';
import { access } from './auth';
import { createPool } from './database';

type ArtifactKind = 'skill' | 'template';
type ArtifactStatus = 'pending' | 'approved' | 'revoked';

export type MarketplaceArtifact = {
  id: string;
  kind: ArtifactKind;
  name: string;
  description: string;
  version: string;
  digest: string;
  status: ArtifactStatus;
};

const approvedSeedBase: readonly MarketplaceArtifact[] = [
  {
    id: 'limestreet-ux',
    kind: 'skill',
    name: 'Limestreet UX',
    description: 'Shared minimalist Hub and workspace design guidance.',
    version: '1.0.0',
    digest: '0'.repeat(64),
    status: 'approved',
  },
  {
    id: 'static-experience',
    kind: 'template',
    name: 'Static Experience',
    description: 'Standalone static application template.',
    version: '1.0.0',
    digest: '0'.repeat(64),
    status: 'approved',
  },
  {
    id: 'business-notes',
    kind: 'template',
    name: 'Business Notes',
    description: 'Full-stack PostgreSQL and OIDC application template.',
    version: '1.0.0',
    digest: '0'.repeat(64),
    status: 'approved',
  },
];

function artifactSeedDigest(artifact: Omit<MarketplaceArtifact, 'digest'>) {
  return createHash('sha256').update(JSON.stringify({
    id: artifact.id,
    kind: artifact.kind,
    name: artifact.name,
    description: artifact.description,
    version: artifact.version,
  })).digest('hex');
}

const approvedSeed = approvedSeedBase.map(artifact => ({
  ...artifact,
  digest: artifactSeedDigest(artifact),
}));

export function validateArtifact(body: unknown): Omit<MarketplaceArtifact, 'digest' | 'status'> & { digest: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid marketplace artifact');
  const value = body as Record<string, unknown>;
  if (typeof value.id !== 'string' || !/^[a-z][a-z0-9.-]{1,63}$/.test(value.id) ||
      (value.kind !== 'skill' && value.kind !== 'template') ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.length > 120 ||
      typeof value.description !== 'string' || value.description.length > 2048 ||
      typeof value.version !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(value.version) ||
      typeof value.digest !== 'string' || !/^[a-f0-9]{64}$/.test(value.digest)) {
    throw new BadRequestException('Invalid marketplace artifact');
  }
  return {
    id: value.id,
    kind: value.kind,
    name: value.name.trim(),
    description: value.description,
    version: value.version,
    digest: value.digest,
  };
}

@Injectable()
export class Marketplace implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();

  async onModuleInit() {
    try {
      await this.pool.query('SELECT id, kind, name, description, version, digest, status FROM marketplace_artifacts LIMIT 0');
      for (const artifact of approvedSeed) {
        await this.pool.query(
          `INSERT INTO marketplace_artifacts
           (id, kind, name, description, version, digest, status, approved_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'approved', now())
           ON CONFLICT (id) DO NOTHING`,
          [artifact.id, artifact.kind, artifact.name, artifact.description, artifact.version, artifact.digest],
        );
      }
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async list(status?: ArtifactStatus) {
    const result = status
      ? await this.pool.query(
          'SELECT id, kind, name, description, version, digest, status FROM marketplace_artifacts WHERE status = $1 ORDER BY id, version',
          [status],
        )
      : await this.pool.query(
          'SELECT id, kind, name, description, version, digest, status FROM marketplace_artifacts ORDER BY id, version',
        );
    return result.rows.map(row => ({
      id: row.id,
      kind: row.kind,
      name: row.name,
      description: row.description,
      version: row.version,
      digest: row.digest,
      status: row.status,
    }));
  }

  async submit(actor: string, body: unknown) {
    const artifact = validateArtifact(body);
    const existing = await this.pool.query(
      'SELECT version FROM marketplace_artifacts WHERE id = $1',
      [artifact.id],
    );
    if (existing.rows[0] && existing.rows[0].version !== artifact.version) {
      throw new BadRequestException('Publish a new immutable artifact ID or use the existing version');
    }
    await this.pool.query(
      `INSERT INTO marketplace_artifacts
       (id, kind, name, description, version, digest, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       ON CONFLICT (id, version) DO NOTHING`,
      [artifact.id, artifact.kind, artifact.name, artifact.description, artifact.version, artifact.digest],
    );
    await this.pool.query(
      `INSERT INTO marketplace_audit (artifact_id, actor, action, detail)
       VALUES ($1, $2, 'submitted', $3)`,
      [artifact.id, actor, { version: artifact.version, digest: artifact.digest }],
    );
    return this.get(artifact.id);
  }

  async get(id: string) {
    const result = await this.pool.query(
      'SELECT id, kind, name, description, version, digest, status FROM marketplace_artifacts WHERE id = $1',
      [id],
    );
    if (!result.rows[0]) throw new BadRequestException('Artifact not found');
    return result.rows[0];
  }

  async approve(id: string, actor: string) {
    const result = await this.pool.query(
      `UPDATE marketplace_artifacts
       SET status = 'approved', approved_at = now(), revoked_at = NULL
       WHERE id = $1 AND status != 'approved'
       RETURNING id, kind, name, description, version, digest, status`,
      [id],
    );
    if (!result.rows[0]) {
      const artifact = await this.get(id);
      if (artifact.status === 'approved') return artifact;
      throw new BadRequestException('Artifact cannot be approved');
    }
    await this.pool.query(
      `INSERT INTO marketplace_audit (artifact_id, actor, action, detail)
       VALUES ($1, $2, 'approved', $3)`,
      [id, actor, { version: result.rows[0].version }],
    );
    return result.rows[0];
  }

  async revoke(id: string, actor: string) {
    const result = await this.pool.query(
      `UPDATE marketplace_artifacts
       SET status = 'revoked', revoked_at = now()
       WHERE id = $1 AND status != 'revoked'
       RETURNING id, kind, name, description, version, digest, status`,
      [id],
    );
    if (!result.rows[0]) {
      const artifact = await this.get(id);
      if (artifact.status === 'revoked') return artifact;
      throw new BadRequestException('Artifact cannot be revoked');
    }
    await this.pool.query(
      `INSERT INTO marketplace_audit (artifact_id, actor, action, detail)
       VALUES ($1, $2, 'revoked', $3)`,
      [id, actor, { version: result.rows[0].version }],
    );
    return result.rows[0];
  }

  async grant(id: string, applicationId: string, granted: unknown, actor: string) {
    if (typeof granted !== 'boolean') throw new BadRequestException('Invalid grant');
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(applicationId)) throw new BadRequestException('Invalid application');
    const artifact = await this.get(id);
    if (artifact.status !== 'approved') throw new ForbiddenException('Artifact is not approved');
    await this.pool.query(
      `INSERT INTO marketplace_grants (artifact_id, application_id, granted, actor)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (artifact_id, application_id)
       DO UPDATE SET granted = EXCLUDED.granted, actor = EXCLUDED.actor, created_at = now()`,
      [id, applicationId, granted, actor],
    );
    await this.pool.query(
      `INSERT INTO marketplace_audit (artifact_id, application_id, actor, action, detail)
       VALUES ($1, $2, $3, $4, '{}'::jsonb)`,
      [id, applicationId, actor, granted ? 'granted' : 'denied'],
    );
    return { artifactId: id, applicationId, granted };
  }

  async install(id: string, applicationId: string, actor: string) {
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(applicationId)) throw new BadRequestException('Invalid application');
    const grant = await this.pool.query(
      `SELECT granted FROM marketplace_grants
       WHERE artifact_id = $1 AND application_id = $2`,
      [id, applicationId],
    );
    if (!grant.rows[0]?.granted) throw new ForbiddenException('Marketplace artifact is not granted');
    const artifact = await this.get(id);
    if (artifact.status !== 'approved') throw new ForbiddenException('Artifact is not approved');
    await this.pool.query(
      `INSERT INTO marketplace_audit (artifact_id, application_id, actor, action, detail)
       VALUES ($1, $2, $3, 'installed', $4)`,
      [id, applicationId, actor, { version: artifact.version, digest: artifact.digest }],
    );
    return { artifactId: id, applicationId, version: artifact.version, digest: artifact.digest };
  }
}

@Controller('api/v1/marketplace')
export class MarketplaceController {
  constructor(private readonly marketplace: Marketplace) {}

  @access('catalogue:read')
  @Get('artifacts')
  list() {
    return this.marketplace.list('approved');
  }

  @access('marketplace:manage')
  @Post('artifacts')
  submit(@Body() body: unknown) {
    return this.marketplace.submit('oidc-member', body);
  }

  @access('marketplace:manage')
  @Post('artifacts/:id/approve')
  approve(@Param('id') id: string) {
    return this.marketplace.approve(id, 'oidc-member');
  }

  @access('marketplace:manage')
  @Post('artifacts/:id/revoke')
  revoke(@Param('id') id: string) {
    return this.marketplace.revoke(id, 'oidc-member');
  }

  @access('marketplace:manage')
  @Post('artifacts/:id/grants/:applicationId')
  grant(
    @Param('id') id: string,
    @Param('applicationId') applicationId: string,
    @Body() body: unknown,
  ) {
    const granted = body && typeof body === 'object'
      ? (body as Record<string, unknown>).granted
      : undefined;
    return this.marketplace.grant(id, applicationId, granted, 'oidc-member');
  }

  @access('catalogue:read')
  @Post('artifacts/:id/install/:applicationId')
  install(
    @Param('id') id: string,
    @Param('applicationId') applicationId: string,
  ) {
    return this.marketplace.install(id, applicationId, 'oidc-member');
  }
}
