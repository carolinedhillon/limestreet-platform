import { BadRequestException, Body, ConflictException, Optional, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Req, ServiceUnavailableException } from '@nestjs/common';
import { ManagedIdentityCredential } from '@azure/identity';
import { ContainerClient, type BlockBlobClient } from '@azure/storage-blob';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { access, Identity } from './auth';

type Group = { title: string; items: string[] };
type Section = { title: string; body: string; decision?: string; banner?: string; footer?: string; layout?: 'framework' | 'metrics'; groups?: Group[] };
type Content = { summary: string; sections: Section[]; format?: 'discussion'; title?: string; subtitle?: string };
export type Proposal = { viewerRole?: string; client: string; name: string; slug: string; title: string; roles: string[]; preview: Content };
const catalogue: Proposal[] = parse(readFileSync(join(__dirname, 'proposals.yaml'), 'utf8'));
const maxContentBytes = 64 * 1024;

export function parseProposalContent(value: unknown): Content {
  const record = (input: unknown): Record<string, unknown> => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid proposal content');
    return input as Record<string, unknown>;
  };
  const text = (input: unknown): string => {
    if (typeof input !== 'string') throw new Error('Invalid proposal content');
    return input;
  };
  const optionalText = (input: unknown): string | undefined => input === undefined ? undefined : text(input);
  const data = record(value);
  if (!Array.isArray(data.sections) || (data.format !== undefined && data.format !== 'discussion')) throw new Error('Invalid proposal content');
  return {
    summary: text(data.summary),
    format: data.format,
    title: optionalText(data.title),
    subtitle: optionalText(data.subtitle),
    sections: data.sections.map(input => {
      const section = record(input);
      if (section.layout !== undefined && section.layout !== 'framework' && section.layout !== 'metrics') throw new Error('Invalid proposal content');
      if (section.groups !== undefined && !Array.isArray(section.groups)) throw new Error('Invalid proposal content');
      return {
        title: text(section.title), body: text(section.body),
        decision: optionalText(section.decision), banner: optionalText(section.banner),
        footer: optionalText(section.footer), layout: section.layout,
        groups: section.groups?.map(input => {
          const group = record(input);
          if (!Array.isArray(group.items)) throw new Error('Invalid proposal content');
          return { title: text(group.title), items: group.items.map(text) };
        }),
      };
    }),
  };
}

export function visibleProposals(entries: Proposal[], roles: string[], client?: string, slug?: string) {
  return entries.filter(item => (client === undefined || client === item.client) &&
    (slug === undefined || slug === item.slug) && Array.isArray(item.roles) &&
    item.roles.some(role => roles.includes(role)));
}

function proposalContainer() {
  const url = process.env.PROPOSALS_CONTAINER_URL;
  const clientId = process.env.REFERENCE_IDENTITY_CLIENT_ID;
  if (!clientId || !url || !/^https:\/\/[a-z0-9]+\.blob\.core\.windows\.net\/[a-z0-9-]+$/.test(url)) {
    throw new ServiceUnavailableException('Proposal storage is not configured');
  }
  return new ContainerClient(url, new ManagedIdentityCredential(clientId));
}

async function privateContent(item: Proposal): Promise<{ content: Content; version: string } | null> {
  try {
    const blob = proposalContainer().getBlobClient(item.client + '/' + item.slug + '.json');
    const properties = await blob.getProperties({ abortSignal: AbortSignal.timeout(10_000) });
    if (!properties.etag || properties.contentLength === undefined || properties.contentLength > maxContentBytes) throw new Error('Invalid proposal blob');
    const bytes = await blob.downloadToBuffer(0, undefined, { conditions: { ifMatch: properties.etag }, abortSignal: AbortSignal.timeout(15_000) });
    return { content: parseProposalContent(JSON.parse(bytes.toString('utf8'))), version: properties.etag };
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode === 404) return null;
    throw new ServiceUnavailableException('Proposal content unavailable');
  }
}

export async function writeProposalBlob(blob: Pick<BlockBlobClient, 'uploadData'>, content: Content, version: string | null, subject: string) {
  const bytes = Buffer.from(JSON.stringify(content));
  if (bytes.length > maxContentBytes) throw new BadRequestException('The proposal exceeds the 64 KB limit');
  try {
    await blob.uploadData(bytes, {
      conditions: version === null ? { ifNoneMatch: '*' } : { ifMatch: version },
      blobHTTPHeaders: { blobContentType: 'application/json; charset=utf-8', blobCacheControl: 'no-store' },
      metadata: { published_by: createHash('sha256').update(subject).digest('hex') },
      abortSignal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 409 || status === 412) throw new ConflictException('The published proposal changed. Reload and review before publishing.');
    throw new ServiceUnavailableException('Could not publish the proposal. Check storage permissions and try again.');
  }
}

async function publishContent(item: Proposal, content: Content, version: string | null, subject: string) {
  await writeProposalBlob(proposalContainer().getBlockBlobClient(item.client + '/' + item.slug + '.json'), content, version, subject);
}

export class ProposalSource {
  entries = catalogue;
  read = privateContent;
  publish = publishContent;
}

@Controller('api/v1/proposals')
export class ProposalsController {
  constructor(private readonly identity: Identity, @Optional() private readonly source: ProposalSource = new ProposalSource()) {}

  @Get(['', ':client', ':client/:slug'])
  @access('proposal-session')
  async read(@Req() request: Request, @Param('client') client?: string, @Param('slug') slug?: string) {
    const preview = this.identity.mode === 'local';
    const roles = preview ? ['Proposals.Admin'] : request.session.member?.proposalRoles ?? [];
    const items = visibleProposals(this.source.entries, roles, client, slug);
    if (!items.length) throw client ? new NotFoundException() : new ForbiddenException();
    const proposals = items.map(({ client, name, slug, title }) => ({ client, name, slug, title }));
    const admin = roles.includes('Proposals.Admin');
    const stored = slug && !preview ? await this.source.read(items[0]) : undefined;
    if (slug && !preview && !stored && !admin) throw new NotFoundException();
    const content = slug ? (preview ? items[0].preview : stored?.content) : undefined;
    const manage = slug && admin && items[0].viewerRole;
    return { preview, proposals, content, ...(manage ? { canManage: true } : {}),
      ...(slug && admin ? { canPublish: true, contentVersion: stored?.version ?? null } : {}) };
  }

  @Post(':client/:slug/publish')
  @access('proposal-admin')
  async publish(@Req() request: Request, @Param('client') client: string, @Param('slug') slug: string, @Body() body: unknown) {
    if (this.identity.mode === 'local') throw new ForbiddenException('Publishing is unavailable in local preview');
    const item = this.source.entries.find(entry => entry.client === client && entry.slug === slug && entry.roles.includes('Proposals.Admin'));
    if (!item) throw new NotFoundException();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Choose a valid proposal JSON file');
    const value = body as Record<string, unknown>;
    if (Object.keys(value).some(key => key !== 'content' && key !== 'version') ||
        !(value.version === null || (typeof value.version === 'string' && value.version.length > 0 && value.version.length <= 256))) {
      throw new BadRequestException('Invalid publish request');
    }
    let content: Content;
    try {
      content = parseProposalContent(value.content);
    } catch {
      throw new BadRequestException('The selected file is not a valid proposal document');
    }
    await this.source.publish(item, content, value.version, this.identity.actor(request).subject);
    return { published: true };
  }
}
