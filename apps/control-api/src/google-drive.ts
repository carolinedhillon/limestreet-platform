import {
  BadGatewayException, BadRequestException, Body, ConflictException, Controller, Delete,
  ForbiddenException, Get, Injectable, NotFoundException, Param, Post, Query, Req, Res, ServiceUnavailableException,
} from '@nestjs/common';
import { parse } from 'yaml';
import { offeringsArticle, offeringsEntry } from './offerings';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { access, Identity } from './auth';
import { parseServiceAccountCredentials, serviceAccountCredentials } from './google-drive-credentials';
import { readFile } from 'node:fs/promises';

const route = '/api/v1/drive';
const cookieName = 'ls_drive';
const connectionLifetime = 8 * 60 * 60 * 1000;
const scope = 'https://www.googleapis.com/auth/drive.metadata.readonly';
const writeScope = 'https://www.googleapis.com/auth/drive';
const localOrigins = new Set(['http://localhost:4200', 'http://127.0.0.1:4200']);

type Client = { clientId: string; clientSecret: string; redirectUri: string };
type Pending = { client: Client; state: string; verifier: string; expiresAt: number; scope: string; exchanging?: boolean };
type Tokens = { accessToken: string; refreshToken?: string; expiresAt: number };
type Connection = { client: Client; tokens: Tokens; scope: string };
type Browser = { owner: string; expiresAt: number; pending?: Pending; connection?: Connection };
type DriveFile = { id: string; name: string; mimeType: string; modifiedTime?: string; webViewLink?: string };
type GoogleTokens = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };

export function driveKeyFile() {
  return process.env.GOOGLE_DRIVE_KEY_FILE || '../../keys/limestreet-516820-73c09c749f61.json';
}

@Injectable()
export class GoogleDriveClient {
  async exchange(client: Client, params: Record<string, string>, requestedScope = scope): Promise<Tokens> {
    const response = await this.getResponse('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, ...params }),
    });
    if (response.status === 400 || response.status === 401) {
      throw new ConflictException('Google authorization expired or was rejected. Reconnect Google Drive.');
    }
    if (!response.ok) throw new BadGatewayException('Google authorization is unavailable.');
    const token = await response.json() as GoogleTokens;
    if (typeof token.access_token !== 'string' || typeof token.expires_in !== 'number' || token.expires_in <= 0 ||
        (token.scope && !token.scope.split(' ').includes(requestedScope))) {
      throw new BadGatewayException('Google did not grant the requested Drive access.');
    }
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresAt: Date.now() + token.expires_in * 1000,
    };
  }

  async listFolder(folderId: string, pageToken?: string, keyJson?: string) {
    return this.list(await this.folderToken(keyJson), pageToken, folderId);
  }

  async testFolder(folderId: string, keyJson?: string) {
    const token = await this.folderToken(keyJson);
    const url = new URL('https://www.googleapis.com/drive/v3/files/' + folderId);
    url.search = new URLSearchParams({ supportsAllDrives: 'true', fields: 'name,mimeType,trashed' }).toString();
    const response = await this.getResponse(url, { headers: { Authorization: 'Bearer ' + token } });
    if (response.status === 403 || response.status === 404) {
      throw new BadRequestException('The service account cannot read this folder. Check the folder ID and share it with the service account.');
    }
    if (!response.ok) throw new BadGatewayException('Google Drive could not verify the folder.');
    const folder = await response.json() as { name: string; mimeType: string; trashed?: boolean };
    if (folder.mimeType !== 'application/vnd.google-apps.folder' || folder.trashed) {
      throw new BadRequestException('Choose a Google Drive folder that is not in the trash.');
    }
    await this.list(token, undefined, folderId);
    return { folderName: folder.name };
  }

  async serviceAccountEmail() {
    const key = JSON.parse(await readFile(driveKeyFile(), 'utf8')) as { client_email?: unknown };
    return typeof key.client_email === 'string' ? key.client_email : null;
  }

  async checkArticlesFolder(folderId: string) {
    const token = await this.folderToken(undefined, 'https://www.googleapis.com/auth/drive.readonly');
    const url = new URL('https://www.googleapis.com/drive/v3/files/' + folderId);
    url.search = new URLSearchParams({ supportsAllDrives: 'true', fields: 'name,mimeType,trashed,driveId,capabilities(canEdit,canAddChildren)' }).toString();
    const response = await this.getResponse(url, { headers: { Authorization: 'Bearer ' + token } });
    if (response.status === 403 || response.status === 404) {
      throw new BadRequestException('The service account cannot read the articles folder. Share it with the service account as Editor.');
    }
    if (!response.ok) throw new BadGatewayException('Google Drive could not verify the articles folder.');
    const folder = await response.json() as { name: string; mimeType: string; trashed?: boolean; driveId?: string; capabilities?: { canEdit?: boolean; canAddChildren?: boolean } };
    if (folder.mimeType !== 'application/vnd.google-apps.folder' || folder.trashed) {
      throw new BadRequestException('The articles folder is not a folder or is in the trash.');
    }
    return {
      folderName: folder.name,
      canEdit: folder.capabilities?.canEdit === true,
      canAddChildren: folder.capabilities?.canAddChildren === true,
      sharedDrive: typeof folder.driveId === 'string',
    };
  }

  async readArticle(fileId: string, keyJson?: string) {
    const token = await this.folderToken(keyJson, 'https://www.googleapis.com/auth/drive.readonly');
    const url = new URL('https://www.googleapis.com/drive/v3/files/' + fileId);
    url.search = new URLSearchParams({ alt: 'media', supportsAllDrives: 'true' }).toString();
    const response = await this.getResponse(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!response.ok || !response.body) throw new BadGatewayException('Google Drive could not read the article file.');
    const reader = response.body.getReader();
    const bytes: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        length += chunk.value.length;
        if (length > 128_000) {
          await reader.cancel();
          throw new BadGatewayException('The article YAML exceeds 128 KB.');
        }
        bytes.push(chunk.value);
      }
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      throw new BadGatewayException('Google Drive interrupted the article download.');
    } finally {
      reader.releaseLock();
    }
    try {
      const article: unknown = parse(Buffer.concat(bytes).toString('utf8'), { maxAliasCount: 0 });
      if (!article || typeof article !== 'object' || !('title' in article) || typeof article.title !== 'string') {
        throw new Error();
      }
      return { article, sourceUrl: 'https://drive.google.com/file/d/' + fileId + '/view' };
    } catch {
      throw new BadGatewayException('The Drive file is not valid article YAML.');
    }
  }

  async folderToken(keyJson?: string, requestedScope = scope) {
    let credentials;
    try {
      credentials = keyJson === undefined
        ? await serviceAccountCredentials(driveKeyFile(), requestedScope)
        : parseServiceAccountCredentials(keyJson, requestedScope);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid service account key file.');
    }
    try {
      const { token } = await credentials.getAccessToken();
      if (token) return token;
    } catch {
      throw new BadGatewayException('Google rejected the key or could not be reached.');
    }
    throw new BadGatewayException('Google did not issue a Drive access token.');
  }

  async createFile(folderId: string, name: string, content: string) {
    const token = await this.folderToken(undefined, writeScope);
    const boundary = randomBytes(16).toString('hex');
    const body = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify({ name, parents: [folderId], mimeType: 'application/x-yaml' }),
      `--${boundary}`,
      'Content-Type: application/x-yaml; charset=UTF-8',
      '',
      content,
      `--${boundary}--`,
      '',
    ].join('\r\n');
    const url = new URL('https://www.googleapis.com/upload/drive/v3/files');
    url.search = new URLSearchParams({ uploadType: 'multipart', supportsAllDrives: 'true', fields: 'id' }).toString();
    const response = await this.getResponse(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    if (!response.ok) {
      throw new BadGatewayException('Google Drive could not create the article. Share the articles folder with the service account as Editor.');
    }
    const file = await response.json() as { id?: unknown };
    if (typeof file.id !== 'string') throw new BadGatewayException('Google Drive did not return the new article.');
    return file.id;
  }

  async trashFile(fileId: string) {
    const token = await this.folderToken(undefined, writeScope);
    const url = new URL('https://www.googleapis.com/drive/v3/files/' + fileId);
    url.search = new URLSearchParams({ supportsAllDrives: 'true' }).toString();
    const response = await this.getResponse(url, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
    if (!response.ok) throw new BadGatewayException('Google Drive could not move the article to the trash.');
  }

  async list(accessToken: string, pageToken?: string, folderId?: string) {
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.search = new URLSearchParams({
      q: folderId ? `trashed = false and '${folderId}' in parents` : 'trashed = false',
      ...(folderId ? { supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' } : {}),
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)',
      pageSize: '50', orderBy: 'modifiedTime desc', ...(pageToken ? { pageToken } : {}),
    }).toString();
    const response = await this.getResponse(url, { headers: { Authorization: 'Bearer ' + accessToken } });
    if (response.status === 401) throw new ConflictException('Google authorization expired. Reconnect Google Drive.');
    if (!response.ok) throw new BadGatewayException('Google Drive could not list files. Check that the Drive API is enabled.');
    return response.json() as Promise<{ files: DriveFile[]; nextPageToken?: string }>;
  }

  private async getResponse(url: string | URL, options: RequestInit) {
    try {
      return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new BadGatewayException('Google could not be reached. Try again.');
    }
  }
}

@Injectable()
export class DriveConnections {
  private readonly browsers = new Map<string, Browser>();

  constructor(private readonly google: GoogleDriveClient) {}

  find(id: string | undefined, owner: string) {
    const browser = id ? this.browsers.get(id) : undefined;
    return browser?.owner === owner && browser.expiresAt > Date.now() ? browser : undefined;
  }

  create(owner: string) {
    for (const [id, browser] of this.browsers) {
      if (browser.expiresAt <= Date.now()) this.browsers.delete(id);
    }
    if (this.browsers.size >= 1_000) throw new ServiceUnavailableException('Drive connection capacity reached.');
    const id = randomBytes(32).toString('hex');
    const browser: Browser = { owner, expiresAt: Date.now() + connectionLifetime };
    this.browsers.set(id, browser);
    return { id, browser };
  }

  begin(browser: Browser, client: Client, requestedScope = scope) {
    const state = randomBytes(32).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    browser.pending = { client, state, verifier, scope: requestedScope, expiresAt: Date.now() + 10 * 60_000 };
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: client.clientId, redirect_uri: client.redirectUri, response_type: 'code',
      scope: requestedScope, state, access_type: 'offline', prompt: 'consent select_account',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString();
    return url.href;
  }

  async complete(browser: Browser, state: unknown, code: unknown) {
    const pending = browser.pending;
    if (!pending || pending.exchanging || pending.expiresAt <= Date.now() || pending.state !== state) return false;
    pending.exchanging = true;
    try {
      if (typeof code !== 'string' || !code || code.length > 4096) return false;
      const { client, verifier } = pending;
      const tokens = await this.google.exchange(client, {
        grant_type: 'authorization_code', code, redirect_uri: client.redirectUri, code_verifier: verifier,
      }, pending.scope);
      if (browser.pending !== pending || browser.expiresAt <= Date.now()) return false;
      browser.connection = { client, tokens, scope: pending.scope };
      return true;
    } finally {
      if (browser.pending === pending) delete browser.pending;
    }
  }

  async files(browser: Browser | undefined, pageToken: unknown, folderId?: string, keyJson?: string) {
    if (pageToken !== undefined && (typeof pageToken !== 'string' || pageToken.length > 4096)) {
      throw new BadRequestException('Invalid page token.');
    }
    if (folderId) return this.google.listFolder(folderId, pageToken, keyJson);
    return this.google.list(await this.token(browser), pageToken);
  }

  async token(browser: Browser | undefined, requiredScope = scope) {
    const connection = browser?.connection;
    if (!connection) throw new ConflictException('Connect Google Drive to list files.');
    if (connection.scope !== requiredScope) throw new ConflictException('Reconnect Google Drive with the required permissions.');
    const { client, tokens } = connection;
    if (tokens.expiresAt <= Date.now() + 30_000) {
      if (!tokens.refreshToken) throw new ConflictException('Google authorization expired. Reconnect Google Drive.');
      const refreshed = await this.google.exchange(client, {
        grant_type: 'refresh_token', refresh_token: tokens.refreshToken,
      }, connection.scope);
      connection.tokens = { ...refreshed, refreshToken: refreshed.refreshToken ?? tokens.refreshToken };
    }
    return connection.tokens.accessToken;
  }

  disconnect(id: string | undefined, owner: string) {
    const browser = this.find(id, owner);
    if (!id || !browser) return;
    delete browser.pending;
    delete browser.connection;
    this.browsers.delete(id);
  }
}

type PublishedArticle = { slug: string; title: string; fileId: string };

const articleSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function articleTemplate(title: string) {
  return [
    `title: ${JSON.stringify(title)}`,
    'subtitle: ""',
    'sections:',
    '  - id: overview',
    '    heading: Overview',
    '    body: Write the article here.',
    '',
  ].join('\n');
}

function editUrl(fileId: string) {
  return 'https://drive.google.com/file/d/' + fileId + '/edit';
}

export function articlesFolderId() {
  const id = process.env.GOOGLE_DRIVE_ARTICLES_FOLDER_ID || process.env.GOOGLE_DRIVE_LIST_FOLDER_ID;
  if (!id) throw new ServiceUnavailableException('Set GOOGLE_DRIVE_LIST_FOLDER_ID to create articles.');
  if (!/^[a-zA-Z0-9_-]{1,256}$/.test(id)) throw new ServiceUnavailableException('The configured article folder ID is invalid.');
  return id;
}

function isPublishedArticle(value: unknown): value is PublishedArticle {
  const entry = value as Partial<PublishedArticle> | null;
  return !!entry && typeof entry.slug === 'string' && articleSlugPattern.test(entry.slug) &&
    entry.slug.length <= 128 && typeof entry.title === 'string' && !!entry.title.trim() && entry.title.length <= 256 &&
    typeof entry.fileId === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(entry.fileId);
}

function publishedArticles(): PublishedArticle[] {
  const legacyFileId = process.env.GOOGLE_DRIVE_ARTICLE_FILE_ID;
  try {
    const entries: unknown = process.env.GOOGLE_DRIVE_ARTICLES !== undefined
      ? JSON.parse(process.env.GOOGLE_DRIVE_ARTICLES)
      : legacyFileId ? [{
        slug: 'month-end-close-ai-explainer',
        title: 'AI Under the Hood: A Month-End Close Investigation',
        fileId: legacyFileId,
      }] : [];
    if (!Array.isArray(entries) || !entries.every(isPublishedArticle) ||
        new Set(entries.map(entry => entry.slug)).size !== entries.length) throw new Error();
    return entries;
  } catch {
    throw new ServiceUnavailableException('The public article configuration is invalid.');
  }
}

@Controller('api/v1/drive')
export class DriveController {
  private managedConnection?: { folderId: string; keyJson?: string };

  constructor(
    private readonly identity: Identity,
    private readonly connections: DriveConnections,
    private readonly google: GoogleDriveClient,
  ) {}

  @access('catalogue:read')
  @Get('connection')
  status(@Req() request: Request) {
    if (this.identity.mode === 'local') {
      const folderId = this.folderId;
      return { connected: !!folderId || !!this.browser(request)?.connection, managed: !!folderId, localSetup: true, folderId };
    }
    return { connected: !!this.browser(request)?.connection };
  }

  @access('catalogue:read')
  @Post('connection')
  connect(@Req() request: Request, @Res({ passthrough: true }) response: Response, @Body() body: unknown) {
    const origin = this.mutationOrigin(request);
    const { clientId, clientSecret } = (body ?? {}) as Partial<Client>;
    if (typeof clientId !== 'string' || !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) ||
        clientId.length > 256 || typeof clientSecret !== 'string' || !clientSecret || clientSecret.length > 256) {
      throw new BadRequestException('Enter a valid Google OAuth client ID and client secret.');
    }
    let browser = this.browser(request);
    if (!browser) {
      const created = this.connections.create(this.owner(request));
      browser = created.browser;
      response.cookie(cookieName, created.id, { ...this.cookieOptions(), maxAge: connectionLifetime });
    }
    const authorizationUrl = this.connections.begin(browser, {
      clientId, clientSecret, redirectUri: origin + route + '/callback',
    });
    return { authorizationUrl };
  }

  @access('connector:manage')
  @Post('managed-connection')
  async configureFolder(@Req() request: Request, @Body() body: unknown) {
    if (this.identity.mode !== 'local') throw new ForbiddenException('Local Drive configuration is unavailable.');
    this.mutationOrigin(request);
    const { folder, keyJson, save } = (body ?? {}) as { folder?: unknown; keyJson?: unknown; save?: unknown };
    if (typeof folder !== 'string' || folder.length > 2048 || typeof save !== 'boolean' ||
        (keyJson !== undefined && (typeof keyJson !== 'string' || keyJson.length > 32_768))) {
      throw new BadRequestException('Enter a folder and choose a valid service account JSON file.');
    }
    const value = folder.trim();
    const folderId = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)(?:[/?#].*)?$/.exec(value)?.[1] ?? value;
    if (!/^[a-zA-Z0-9_-]{1,256}$/.test(folderId) || folderId === 'root') {
      throw new BadRequestException('Enter a Google Drive folder link or folder ID.');
    }
    const selectedKey = keyJson ?? this.managedConnection?.keyJson;
    const result = await this.google.testFolder(folderId, selectedKey);
    if (save) this.managedConnection = { folderId, keyJson: selectedKey };
    return result;
  }

  @access('catalogue:read')
  @Get('callback')
  async callback(@Req() request: Request, @Res() response: Response, @Query('state') state: unknown, @Query('code') code: unknown) {
    const browser = this.browser(request);
    let connected = false;
    try {
      if (browser) connected = await this.connections.complete(browser, state, code);
    } catch (error) {
      if (!(error instanceof BadGatewayException || error instanceof ConflictException)) throw error;
    }
    response.redirect(303, connected ? '/drive' : '/drive?connection=failed');
  }

  @access('public')
  @Get('articles')
  articles() {
    return this.articleIndex(false);
  }

  @access('catalogue:register')
  @Get('articles/manage')
  manageArticles() {
    return this.articleIndex(true);
  }

  private articleIndex(withEditUrls: boolean) {
    const entries: { slug: string; title: string; editUrl?: string }[] = publishedArticles()
      .map(({ slug, title, fileId }) => (withEditUrls ? { slug, title, editUrl: editUrl(fileId) } : { slug, title }));
    if (!entries.some(entry => entry.slug === offeringsEntry.slug)) entries.push(offeringsEntry);
    return entries;
  }

  @access('public')
  @Get('articles/:slug')
  article(@Param('slug') slug: string) {
    const article = publishedArticles().find(entry => entry.slug === slug);
    if (article) return this.google.readArticle(article.fileId);
    if (slug === offeringsEntry.slug) {
      if (this.identity.mode === 'local') {
        return offeringsArticle(process.env.LOCAL_OFFERINGS_CLIENTS, process.env.LOCAL_OFFERINGS_RESEARCH);
      }
      return offeringsArticle();
    }
    throw new NotFoundException('Article not found.');
  }

  @access('catalogue:register')
  @Post('articles')
  async createArticle(@Req() request: Request, @Body() body: unknown) {
    this.mutationOrigin(request);
    const { slug, title } = (body ?? {}) as { slug?: unknown; title?: unknown };
    if (typeof slug !== 'string' || slug.length > 128 || !articleSlugPattern.test(slug) ||
        typeof title !== 'string' || !title.trim() || title.trim().length > 256) {
      throw new BadRequestException('Enter a lowercase hyphenated slug and a title up to 256 characters.');
    }
    if (slug === offeringsEntry.slug || publishedArticles().some(entry => entry.slug === slug)) {
      throw new ConflictException('An article with this slug already exists.');
    }
    const trimmed = title.trim();
    const fileId = await this.google.createFile(articlesFolderId(), slug + '.yaml', articleTemplate(trimmed));
    return {
      slug, title: trimmed, fileId, editUrl: editUrl(fileId), restartRequired: true,
      catalogueEntry: { slug, title: trimmed, fileId },
    };
  }

  @access('catalogue:register')
  @Delete('articles/:slug')
  async deleteArticle(@Req() request: Request, @Param('slug') slug: string) {
    this.mutationOrigin(request);
    const article = publishedArticles().find(entry => entry.slug === slug);
    if (!article) {
      if (slug === offeringsEntry.slug) throw new BadRequestException('The built-in Offerings article cannot be deleted.');
      throw new NotFoundException('Article not found.');
    }
    await this.google.trashFile(article.fileId);
    return { slug, trashed: true, restartRequired: true };
  }

  @access('catalogue:read')
  @Get('files')
  files(@Req() request: Request, @Query('pageToken') pageToken: unknown) {
    return this.connections.files(this.browser(request), pageToken, this.folderId, this.managedConnection?.keyJson);
  }

  @access('catalogue:read')
  @Delete('connection')
  disconnect(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.mutationOrigin(request);
    this.connections.disconnect(this.cookieId(request), this.owner(request));
    response.clearCookie(cookieName, this.cookieOptions());
    return { connected: false };
  }

  private get folderId() {
    if (this.identity.mode !== 'local') return undefined;
    const id = this.managedConnection?.folderId ?? process.env.GOOGLE_DRIVE_LIST_FOLDER_ID;
    if (id && !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new ServiceUnavailableException('The configured Google Drive folder ID is invalid.');
    }
    return id;
  }

  private mutationOrigin(request: Request) {
    const origin = this.identity.hubOrigin(request);
    // OIDC origin validation is also enforced by the workspace access guard.
    if (!origin || (this.identity.mode === 'local' && !localOrigins.has(origin))) {
      throw new ForbiddenException('Invalid Hub origin.');
    }
    return origin;
  }

  private owner(request: Request) {
    return this.identity.mode === 'local' ? 'local' : request.sessionID;
  }

  private cookieId(request: Request) {
    return /(?:^|;\s*)ls_drive=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
  }

  private browser(request: Request) {
    return this.connections.find(this.cookieId(request), this.owner(request));
  }

  private cookieOptions() {
    return { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: route };
  }
}
