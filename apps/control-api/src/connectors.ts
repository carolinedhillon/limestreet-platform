import { BadRequestException, Controller, Delete, Get, Injectable, OnModuleDestroy, OnModuleInit, Param, Post, Body } from '@nestjs/common';
import { access } from './auth';
import { createPool } from './database';

export type ConnectorContract = {
  id: 'github-repository' | 'azure-storage';
  name: string;
  credentialType: 'github-app' | 'managed-identity';
  scopes: readonly string[];
  secretReferenceRequired: boolean;
};

export const connectorContracts: readonly ConnectorContract[] = [
  {
    id: 'github-repository',
    name: 'GitHub repository',
    credentialType: 'github-app',
    scopes: ['contents:write', 'metadata:read', 'workflows:write'],
    secretReferenceRequired: true,
  },
  {
    id: 'azure-storage',
    name: 'Azure Storage',
    credentialType: 'managed-identity',
    scopes: ['blob:data-contributor'],
    secretReferenceRequired: false,
  },
];

type ConnectorGrant = {
  applicationId: string;
  connectorId: ConnectorContract['id'];
  secretRef: string | null;
  scopes: string[];
  expiresAt: string | null;
};

const grantProbe = 'SELECT application_id, connector_id, secret_ref, scopes, expires_at FROM connector_grants LIMIT 0';

export function validateConnectorGrant(body: unknown): Omit<ConnectorGrant, 'secretRef'> & { secretRef?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid connector grant');
  const value = body as Record<string, unknown>;
  const contract = connectorContracts.find(item => item.id === value.connectorId);
  if (!contract ||
      typeof value.applicationId !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,62}$/.test(value.applicationId) ||
      !Array.isArray(value.scopes) ||
      value.scopes.length === 0 ||
      value.scopes.some(scope => typeof scope !== 'string' || !contract.scopes.includes(scope))) {
    throw new BadRequestException('Invalid connector, application or scope');
  }
  const secretRef = value.secretRef;
  if (contract.secretReferenceRequired) {
    if (typeof secretRef !== 'string' || !/^[A-Z][A-Z0-9_]{2,127}$/.test(secretRef)) {
      throw new BadRequestException('Invalid secret reference');
    }
  } else if (secretRef !== undefined) {
    throw new BadRequestException('Managed identity connectors do not accept a secret reference');
  }
  let expiresAt: string | null = null;
  if (value.expiresAt !== undefined) {
    if (typeof value.expiresAt !== 'string') throw new BadRequestException('Invalid expiry');
    const date = new Date(value.expiresAt);
    if (!Number.isFinite(date.valueOf())) throw new BadRequestException('Invalid expiry');
    expiresAt = date.toISOString();
  }
  return {
    applicationId: value.applicationId,
    connectorId: contract.id,
    ...(typeof secretRef === 'string' ? { secretRef } : {}),
    scopes: [...new Set(value.scopes as string[])],
    expiresAt,
  };
}

@Injectable()
export class ConnectorRegistry implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();

  async onModuleInit() {
    try {
      await this.pool.query(grantProbe);
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async list(applicationId?: string) {
    if (!applicationId) {
      return this.pool.query<{ application_id: string; connector_id: string; secret_ref: string | null; scopes: string[]; expires_at: Date | null }>(
        'SELECT application_id, connector_id, secret_ref, scopes, expires_at FROM connector_grants ORDER BY application_id, connector_id',
      ).then(result => result.rows.map(row => ({
        applicationId: row.application_id,
        connectorId: row.connector_id,
        ...(row.secret_ref ? { secretRef: row.secret_ref } : {}),
        scopes: row.scopes,
        expiresAt: row.expires_at?.toISOString() ?? null,
      })));
    }
    const result = await this.pool.query<{ connector_id: string; secret_ref: string | null; scopes: string[]; expires_at: Date | null }>(
      'SELECT connector_id, secret_ref, scopes, expires_at FROM connector_grants WHERE application_id = $1 ORDER BY connector_id',
      [applicationId],
    );
    return result.rows.map(row => ({
      connectorId: row.connector_id,
      ...(row.secret_ref ? { secretRef: row.secret_ref } : {}),
      scopes: row.scopes,
      expiresAt: row.expires_at?.toISOString() ?? null,
    }));
  }

  async grant(grant: ReturnType<typeof validateConnectorGrant>) {
    const result = await this.pool.query(
      `INSERT INTO connector_grants (application_id, connector_id, secret_ref, scopes, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (application_id, connector_id) DO UPDATE
       SET secret_ref = EXCLUDED.secret_ref, scopes = EXCLUDED.scopes, expires_at = EXCLUDED.expires_at
       RETURNING application_id, connector_id, secret_ref, scopes, expires_at`,
      [grant.applicationId, grant.connectorId, grant.secretRef ?? null, grant.scopes, grant.expiresAt],
    );
    const row = result.rows[0] as { application_id: string; connector_id: string; secret_ref: string | null; scopes: string[]; expires_at: Date | null };
    return {
      applicationId: row.application_id,
      connectorId: row.connector_id,
      ...(row.secret_ref ? { secretRef: row.secret_ref } : {}),
      scopes: row.scopes,
      expiresAt: row.expires_at?.toISOString() ?? null,
    };
  }

  async revoke(applicationId: string, connectorId: string) {
    if (!connectorContracts.some(contract => contract.id === connectorId)) {
      throw new BadRequestException('Invalid connector');
    }
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(applicationId)) {
      throw new BadRequestException('Invalid application');
    }
    await this.pool.query(
      'DELETE FROM connector_grants WHERE application_id = $1 AND connector_id = $2',
      [applicationId, connectorId],
    );
  }
}

@Controller('api/v1/connectors')
export class ConnectorsController {
  constructor(private readonly connectors: ConnectorRegistry) {}

  @access('catalogue:read')
  @Get()
  contracts() {
    return connectorContracts;
  }

  @access('catalogue:read')
  @Get(':applicationId/grants')
  grants(@Param('applicationId') applicationId: string) {
    return this.connectors.list(applicationId);
  }

  @access('connector:manage')
  @Post('grants')
  grant(@Body() body: unknown) {
    return this.connectors.grant(validateConnectorGrant(body));
  }

  @access('connector:manage')
  @Delete(':applicationId/grants/:connectorId')
  revoke(@Param('applicationId') applicationId: string, @Param('connectorId') connectorId: string) {
    return this.connectors.revoke(applicationId, connectorId);
  }
}
