import {
  BadGatewayException, BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Logger,
  OnModuleDestroy, Param, Post, Query, Req, Res, ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Request, Response } from 'express';
import { access, Identity } from './auth';
import { createPool } from './database';
import { DriveConnections, GoogleDriveClient } from './google-drive';
import { downloadLogo, findLogoCandidates, imageType, toPng } from './logo-website';

const route = '/api/v1/client-logos';
const cookie = 'ls_logo_drive';
const writeScope = 'https://www.googleapis.com/auth/drive';
const maxImage = 2_000_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Sector = 'banking' | 'insurance' | 'other';
type LogoRow = { id: string; name: string; website: string | null; driveFileId: string | null; mimeType: string | null; sector?: Sector };
const columns = 'id, name, website, drive_file_id AS "driveFileId", mime_type AS "mimeType", sector';
const sectors: readonly Sector[] = ['banking', 'insurance', 'other'];

function folderId() {
  const id = process.env.GOOGLE_DRIVE_LOGOS_FOLDER_ID;
  if (!id || !/^[a-zA-Z0-9_-]{1,256}$/.test(id)) {
    throw new ServiceUnavailableException('Configure GOOGLE_DRIVE_LOGOS_FOLDER_ID and share the folder with the service account.');
  }
  return id;
}

function googleClient() {
  let clientId = process.env.GOOGLE_DRIVE_LOGOS_CLIENT_ID;
  let clientSecret = process.env.GOOGLE_DRIVE_LOGOS_CLIENT_SECRET;
  if (!clientId && !clientSecret) {
    try {
      const file = JSON.parse(readFileSync(
        process.env.GOOGLE_DRIVE_LOGOS_CLIENT_FILE || '../../keys/client_secret.apps.googleusercontent.com.json', 'utf8',
      )) as { web?: { client_id?: unknown; client_secret?: unknown } };
      if (typeof file.web?.client_id === 'string') clientId = file.web.client_id;
      if (typeof file.web?.client_secret === 'string') clientSecret = file.web.client_secret;
    } catch {
      return undefined;
    }
  }
  if (!clientId || !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) ||
      clientId.length > 256 || !clientSecret?.trim() || clientSecret.length > 256) return undefined;
  return { clientId, clientSecret };
}

function publicRecord(row: LogoRow) {
  return { id: row.id, name: row.name, website: row.website, sector: row.sector ?? 'other', hasLogo: !!row.driveFileId };
}

function inputSector(value: unknown, current: Sector | undefined): Sector {
  if (value === undefined) return current ?? 'other';
  if (!sectors.includes(value as Sector)) throw new BadRequestException('Choose banking, insurance or other as the sector.');
  return value as Sector;
}

function inputName(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 120 || /[\u0000-\u001f]/.test(value)) {
    throw new BadRequestException('Enter a company name of up to 120 characters.');
  }
  return value.trim();
}

function inputWebsite(value: unknown) {
  if (value === undefined || value === '') return null;
  const url = typeof value === 'string' && value.length <= 2048 ? URL.parse(value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password) throw new BadRequestException('Enter a valid HTTPS website.');
  return url.href;
}

@Injectable()
export class ClientLogos implements OnModuleDestroy {
  private readonly pool = createPool();
  private readonly logger = new Logger(ClientLogos.name);

  constructor(private readonly google: GoogleDriveClient) {
    this.pool.on('error', error => this.logger.error(error.message));
  }

  async onModuleDestroy() { await this.pool.end(); }

  async list() {
    const { rows } = await this.pool.query<LogoRow>('SELECT ' + columns + ' FROM client_logos ORDER BY sort_order, lower(name), id');
    return rows.map(publicRecord);
  }

  async read(id: string) {
    if (!uuid.test(id)) throw new BadRequestException('Invalid company ID.');
    const { rows } = await this.pool.query<LogoRow>('SELECT ' + columns + ' FROM client_logos WHERE id = $1', [id]);
    if (!rows[0]?.driveFileId) throw new BadRequestException('No logo is saved for this company.');
    const token = await this.google.folderToken(undefined, 'https://www.googleapis.com/auth/drive.readonly');
    const url = new URL('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(rows[0].driveFileId));
    url.searchParams.set('alt', 'media');
    url.searchParams.set('supportsAllDrives', 'true');
    let response: globalThis.Response;
    try {
      response = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new BadGatewayException('Google Drive could not be reached.');
    }
    if (!response.ok || !response.body) throw new BadGatewayException('Google Drive could not read this logo. Check folder sharing.');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > maxImage) {
          await reader.cancel();
          throw new BadGatewayException('The saved logo exceeds 2 MB.');
        }
        chunks.push(chunk.value);
      }
    } finally { reader.releaseLock(); }
    const bytes = Buffer.concat(chunks);
    const mimeType = imageType(bytes);
    if (mimeType !== rows[0].mimeType) throw new BadGatewayException('The saved logo has an unexpected file type.');
    return { bytes, mimeType };
  }

  async save(body: unknown, token: string) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Enter the company details.');
    const input = body as Record<string, unknown>;
    const name = inputName(input.name);
    const website = inputWebsite(input.website);
    const id = input.id === undefined ? randomUUID() : input.id;
    if (typeof id !== 'string' || !uuid.test(id)) throw new BadRequestException('Invalid company ID.');
    const current = await this.pool.query<LogoRow>('SELECT ' + columns + ' FROM client_logos WHERE id = $1', [id]);
    if (input.id !== undefined && !current.rows.length) throw new BadRequestException('Company not found.');
    const sector = inputSector(input.sector, current.rows[0]?.sector);

    const logoUrl = input.logoUrl ?? (typeof input.imageUrl === 'string' ? input.imageUrl : undefined);
    const faviconUrl = typeof input.faviconUrl === 'string' ? input.faviconUrl : undefined;
    if ((logoUrl !== undefined && typeof logoUrl !== 'string') || (faviconUrl !== undefined && typeof faviconUrl !== 'string') ||
        (input.imageBase64 !== undefined && typeof input.imageBase64 !== 'string') ||
        (input.faviconBase64 !== undefined && typeof input.faviconBase64 !== 'string')) {
      throw new BadRequestException('Choose one valid logo and favicon image.');
    }

    let logo: { bytes: Buffer; mimeType: string } | undefined;
    let favicon: { bytes: Buffer; mimeType: string } | undefined;

    if (typeof input.imageBase64 === 'string') {
      logo = await this.base64Image(input.imageBase64);
    } else if (typeof logoUrl === 'string') {
      logo = await downloadLogo(logoUrl);
    }

    if (typeof input.faviconBase64 === 'string') {
      favicon = await this.base64Image(input.faviconBase64);
    } else if (typeof faviconUrl === 'string') {
      favicon = await downloadLogo(faviconUrl);
    }

    const logoFileId = logo ? await this.upload(token, name + '-logo', logo) : null;
    const faviconFileId = favicon ? await this.upload(token, name, favicon) : null;
    const fileId = logoFileId ?? faviconFileId ?? current.rows[0]?.driveFileId ?? null;

    try {
      const result = await this.pool.query<LogoRow>(
        `INSERT INTO client_logos (id, name, website, drive_file_id, mime_type, sector)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, website = EXCLUDED.website,
           drive_file_id = EXCLUDED.drive_file_id, mime_type = EXCLUDED.mime_type, sector = EXCLUDED.sector
         RETURNING ${columns}`,
        [id, name, website, fileId, logo?.mimeType ?? favicon?.mimeType ?? current.rows[0]?.mimeType ?? null, sector],
      );
      return publicRecord(result.rows[0]);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new ConflictException('A company with this name already exists.');
      throw error;
    }
  }

  async remove(id: string) {
    if (!uuid.test(id)) throw new BadRequestException('Invalid company ID.');
    const { rows } = await this.pool.query<LogoRow>(
      'SELECT ' + columns + ' FROM client_logos WHERE id = $1',
      [id],
    );
    if (!rows.length) throw new BadRequestException('Company not found.');
    await this.pool.query('DELETE FROM client_logos WHERE id = $1', [id]);
  }

  private async base64Image(value: string) {
    if (value.length > Math.ceil(maxImage / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
      throw new BadRequestException('Choose an image smaller than 2 MB.');
    }
    const bytes = Buffer.from(value, 'base64');
    if (!bytes.length || bytes.length > maxImage) throw new BadRequestException('Choose an image smaller than 2 MB.');
    return { bytes: await toPng(bytes), mimeType: 'image/png' as const };
  }

  private async upload(token: string, fileName: string, image: { bytes: Buffer; mimeType: string }) {
    const boundary = 'limestreet-' + randomUUID();
    const metadata = JSON.stringify({ name: fileName, parents: [folderId()] });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${image.mimeType}\r\n\r\n`),
      image.bytes, Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    let response: globalThis.Response;
    try {
      response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&supportsAllDrives=true', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': `multipart/related; boundary=${boundary}` },
        body, redirect: 'error', signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new BadGatewayException('Google Drive could not be reached for upload.');
    }
    if (response.status === 401) throw new ConflictException('Google authorization expired. Connect again.');
    if (!response.ok) {
      throw new BadGatewayException('Google Drive rejected the upload. Check folder access and Google permissions.');
    }
    const result = await response.json() as { id?: unknown };
    if (typeof result.id !== 'string' || !/^[\w-]{1,256}$/.test(result.id)) throw new BadGatewayException('Google Drive did not return a file ID.');
    return result.id;
  }
}

@Controller('api/v1/client-logos')
export class ClientLogosController {
  constructor(
    private readonly logos: ClientLogos,
    private readonly identity: Identity,
    private readonly connections: DriveConnections,
    private readonly google: GoogleDriveClient,
  ) {}

  @access('public')
  @Get()
  list() { return this.logos.list(); }

  @access('public')
  @Get(':id/image')
  async image(@Param('id') id: string, @Res() response: Response) {
    const image = await this.logos.read(id);
    response.set('X-Content-Type-Options', 'nosniff').type(image.mimeType).send(image.bytes);
  }

  @access('connector:manage')
  @Get('connection/status')
  status(@Req() request: Request) {
    return {
      connected: !!process.env.GOOGLE_DRIVE_LOGOS_FOLDER_ID || !!this.browser(request)?.connection,
      configured: !!process.env.GOOGLE_DRIVE_LOGOS_FOLDER_ID || !!googleClient(),
    };
  }

  @access('connector:manage')
  @Post('connection')
  connect(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const origin = this.origin(request);
    const client = googleClient();
    if (!client) throw new ServiceUnavailableException('Google sign-in is not configured. Configure the logo OAuth client on the server.');
    const created = this.connections.create(this.owner(request));
    response.cookie(cookie, created.id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: route, maxAge: 8 * 60 * 60 * 1000 });
    return { authorizationUrl: this.connections.begin(created.browser, {
      ...client, redirectUri: origin + route + '/callback',
    }, writeScope) };
  }

  @access('connector:manage')
  @Get('callback')
  async callback(@Req() request: Request, @Res() response: Response, @Query('state') state: unknown, @Query('code') code: unknown) {
    const browser = this.browser(request);
    const connected = browser ? await this.connections.complete(browser, state, code) : false;
    response.redirect(303, '/logos?logoConnection=' + (connected ? 'connected' : 'failed'));
  }

  @access('connector:manage')
  @Post('candidates')
  candidates(@Req() request: Request, @Body() body: { website?: unknown }) {
    this.origin(request);
    return findLogoCandidates(body?.website);
  }

  @access('connector:manage')
  @Get('preview')
  async preview(@Query('url') url: unknown, @Res() response: Response) {
    const image = await downloadLogo(url);
    response.set('X-Content-Type-Options', 'nosniff').type(image.mimeType).send(image.bytes);
  }

  @access('connector:manage')
  @Post()
  async save(@Req() request: Request, @Body() body: unknown) {
    this.origin(request);
    let token: string;
    try {
      token = await this.connections.token(this.browser(request), writeScope);
    } catch {
      token = await this.google.folderToken(undefined, writeScope);
    }
    return this.logos.save(body, token);
  }

  @access('connector:manage')
  @Delete(':id')
  remove(@Req() request: Request, @Param('id') id: string) {
    this.origin(request);
    return this.logos.remove(id);
  }

  private owner(request: Request) { return this.identity.mode === 'local' ? 'local' : request.sessionID; }
  private browser(request: Request) {
    const id = /(?:^|;\s*)ls_logo_drive=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
    return this.connections.find(id, this.owner(request));
  }
  private origin(request: Request) {
    const origin = this.identity.hubOrigin(request);
    if (!origin || (this.identity.mode === 'local' && !['http://localhost:4200', 'http://127.0.0.1:4200'].includes(origin))) {
      throw new BadRequestException('Invalid Hub origin.');
    }
    return origin;
  }
}
