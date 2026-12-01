import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Injectable,
  OnModuleDestroy, OnModuleInit, Param, Post, Headers,
} from '@nestjs/common';
import { access } from './auth';
import { createPool } from './database';

type GuestStatus = 'pending' | 'active' | 'revoked' | 'expired';
const allowedScopes = new Set(['catalogue:read', 'release:read']);

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function validHashMatches(stored: string, supplied: string) {
  const left = Buffer.from(stored, 'hex');
  const right = Buffer.from(hash(supplied), 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

export function validateGuestInvite(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid guest invite');
  const value = body as Record<string, unknown>;
  if (typeof value.applicationId !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,62}$/.test(value.applicationId) ||
      typeof value.label !== 'string' || !value.label.trim() || value.label.length > 120 ||
      !Array.isArray(value.scopes) || value.scopes.length === 0 ||
      value.scopes.some(scope => typeof scope !== 'string' || !allowedScopes.has(scope))) {
    throw new BadRequestException('Invalid guest application, label or scopes');
  }
  if (value.expiresAt !== undefined) {
    if (typeof value.expiresAt !== 'string') throw new BadRequestException('Invalid expiry');
    const expires = new Date(value.expiresAt);
    if (!Number.isFinite(expires.valueOf()) || expires.valueOf() <= Date.now()) {
      throw new BadRequestException('Expiry must be in the future');
    }
  }
  const expires = value.expiresAt
    ? new Date(value.expiresAt).toISOString()
    : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  return {
    applicationId: value.applicationId,
    label: value.label.trim(),
    scopes: [...new Set(value.scopes as string[])],
    expiresAt: expires,
  };
}

@Injectable()
export class ExternalAccess implements OnModuleInit, OnModuleDestroy {
  private readonly pool = createPool();

  async onModuleInit() {
    try {
      await this.pool.query('SELECT id, application_id, label, invite_hash, scopes, status, expires_at FROM external_guests LIMIT 0');
      await this.pool.query(
        `UPDATE external_guests SET status = 'expired'
         WHERE status IN ('pending', 'active') AND expires_at <= now()`,
      );
    } catch (error) {
      await this.pool.end();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async invite(actor: string, body: unknown) {
    const invite = validateGuestInvite(body);
    const id = randomUUID();
    const token = randomBytes(32).toString('base64url');
    await this.pool.query(
      `INSERT INTO external_guests
       (id, application_id, label, invite_hash, scopes, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)`,
      [id, invite.applicationId, invite.label, hash(token), invite.scopes, invite.expiresAt],
    );
    await this.pool.query(
      `INSERT INTO external_guest_audit (guest_id, actor, action, detail)
       VALUES ($1, $2, 'invited', $3)`,
      [id, actor, { applicationId: invite.applicationId, scopes: invite.scopes, expiresAt: invite.expiresAt }],
    );
    return { id, token, applicationId: invite.applicationId, scopes: invite.scopes, expiresAt: invite.expiresAt };
  }

  async redeem(token: unknown) {
    if (typeof token !== 'string' || token.length < 43 || token.length > 128) {
      throw new BadRequestException('Invalid guest token');
    }
    const candidates = await this.pool.query(
      `SELECT id, application_id, label, invite_hash, scopes, status, expires_at
       FROM external_guests
       WHERE status = 'pending' AND expires_at > now()`,
    );
    const guest = candidates.rows.find(row => validHashMatches(row.invite_hash, token));
    if (!guest) throw new ForbiddenException('Guest invite is invalid or expired');

    const sessionToken = randomBytes(32).toString('base64url');
    const sessionId = randomUUID();
    const expiresAt = guest.expires_at.toISOString();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE external_guests
         SET status = 'active', redeemed_at = now()
         WHERE id = $1`,
        [guest.id],
      );
      await client.query(
        `INSERT INTO external_guest_sessions (id, guest_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [sessionId, guest.id, hash(sessionToken), expiresAt],
      );
      await client.query(
        `INSERT INTO external_guest_audit (guest_id, actor, action, detail)
         VALUES ($1, 'guest', 'redeemed', '{}'::jsonb)`,
        [guest.id],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return {
      guestId: guest.id,
      sessionToken,
      applicationId: guest.application_id,
      scopes: guest.scopes,
      expiresAt,
    };
  }

  async authenticate(authorization: unknown) {
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
      throw new ForbiddenException('Guest session required');
    }
    const token = authorization.slice(7);
    const result = await this.pool.query(
      `SELECT s.id, s.guest_id, s.token_hash, s.expires_at, g.application_id, g.label, g.scopes, g.status
       FROM external_guest_sessions s
       JOIN external_guests g ON g.id = s.guest_id
       WHERE s.revoked_at IS NULL
         AND s.expires_at > now()
         AND g.status = 'active'`,
    );
    const session = result.rows.find(row =>
      validHashMatches(row.token_hash, token) && row.expires_at.valueOf() > Date.now(),
    );
    if (!session) throw new ForbiddenException('Guest session is invalid, revoked or expired');
    return {
      guestId: session.guest_id,
      applicationId: session.application_id,
      label: session.label,
      scopes: session.scopes,
      expiresAt: session.expires_at.toISOString(),
    };
  }

  async revoke(id: string, actor: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE external_guests
         SET status = 'revoked', revoked_at = now()
         WHERE id = $1 AND status != 'revoked'
         RETURNING id`,
        [id],
      );
      if (!result.rows[0]) throw new BadRequestException('Guest not found');
      await client.query(
        `UPDATE external_guest_sessions
         SET revoked_at = now()
         WHERE guest_id = $1 AND revoked_at IS NULL`,
        [id],
      );
      await client.query(
        `INSERT INTO external_guest_audit (guest_id, actor, action, detail)
         VALUES ($1, $2, 'revoked', '{}'::jsonb)`,
        [id, actor],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { id, status: 'revoked' };
  }

  async status(authorization: unknown) {
    const guest = await this.authenticate(authorization);
    await this.pool.query(
      `INSERT INTO external_guest_audit (guest_id, actor, action, detail)
       VALUES ($1, 'guest', 'accessed', $2)`,
      [guest.guestId, { applicationId: guest.applicationId, scopes: guest.scopes }],
    );
    return guest;
  }
}

@Controller('api/v1/external')
export class ExternalAccessController {
  constructor(private readonly external: ExternalAccess) {}

  @access('external:manage')
  @Post('guests')
  invite(@Body() body: unknown) {
    return this.external.invite('oidc-member', body);
  }

  @access('public')
  @Post('redeem')
  redeem(@Body() body: unknown) {
    const token = body && typeof body === 'object'
      ? (body as Record<string, unknown>).token
      : undefined;
    return this.external.redeem(token);
  }

  @access('public')
  @Get('status')
  status(@Headers('authorization') authorization: string | undefined) {
    return this.external.status(authorization);
  }

  @access('external:manage')
  @Post('guests/:id/revoke')
  revoke(@Param('id') id: string) {
    return this.external.revoke(id, 'oidc-member');
  }
}
