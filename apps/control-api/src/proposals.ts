import { BadRequestException, Body, ConflictException, Optional, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Req, ServiceUnavailableException } from '@nestjs/common';
import { ManagedIdentityCredential } from '@azure/identity';
import { ContainerClient, type BlockBlobClient } from '@azure/storage-blob';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { access, Identity } from './auth';

type Entry = { title: string; description?: string; icon?: string };
type Group = { title: string; items: string[]; entries?: Entry[]; icon?: string; description?: string; id?: string; target?: string };
type People = { title?: string; items: { name: string; role: string; description?: string }[] };
type Clients = { title?: string };
type Roadmap = {
  milestones?: { month: number; title: string }[];
  lanes: {
    title: string; description: string; icon: string;
    bars: { title: string; description: string; icon: string; category: 'backlog' | 'foundation' | 'modernisation' | 'innovation'; start: number; end: number; details?: string; activities?: string[]; outcomes?: string[] }[];
  }[];
};
type Section = { title: string; body: string; id?: string; icon?: string; description?: string; decision?: string; banner?: string; footer?: string; footerIcon?: string; layout?: 'framework' | 'metrics' | 'pillars' | 'team'; groups?: Group[]; people?: People; clients?: Clients; roadmap?: Roadmap };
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
  const optionalTexts = (input: unknown): string[] | undefined => {
    if (input === undefined) return undefined;
    if (!Array.isArray(input)) throw new Error('Invalid proposal content');
    return input.map(text);
  };
  const anchor = (input: unknown): string | undefined => {
    if (input === undefined) return undefined;
    if (typeof input !== 'string' || !/^[a-z][a-z0-9-]*$/.test(input)) throw new Error('Invalid proposal anchor');
    return input;
  };
  const month = (input: unknown): number => {
    if (typeof input !== 'number' || !Number.isInteger(input) || input < 1 || input > 12) throw new Error('Invalid roadmap month');
    return input;
  };
  const labelled = (input: unknown) => {
    const data = record(input);
    return { title: text(data.title), description: text(data.description), icon: text(data.icon) };
  };
  const roadmap = (input: unknown): Roadmap | undefined => {
    if (input === undefined) return undefined;
    const data = record(input);
    if (!Array.isArray(data.lanes) || !data.lanes.length || (data.milestones !== undefined && !Array.isArray(data.milestones))) throw new Error('Invalid roadmap');
    return {
      milestones: Array.isArray(data.milestones) ? data.milestones.map((input: unknown) => {
        const milestone = record(input);
        return { month: month(milestone.month), title: text(milestone.title) };
      }) : undefined,
      lanes: data.lanes.map(input => {
        const lane = record(input);
        if (!Array.isArray(lane.bars) || !lane.bars.length) throw new Error('Invalid roadmap bars');
        return {
          ...labelled(lane),
          bars: lane.bars.map(input => {
            const bar = record(input);
            const start = month(bar.start), end = month(bar.end);
            const category = bar.category;
            if (start > end || (category !== 'backlog' && category !== 'foundation' && category !== 'modernisation' && category !== 'innovation')) throw new Error('Invalid roadmap bar');
            return { ...labelled(bar), category, start, end, details: optionalText(bar.details),
              activities: optionalTexts(bar.activities), outcomes: optionalTexts(bar.outcomes) };
          }),
        };
      }),
    };
  };
  const people = (input: unknown): People | undefined => {
    if (input === undefined) return undefined;
    const data = record(input);
    if (!Array.isArray(data.items)) throw new Error('Invalid proposal people');
    return {
      title: optionalText(data.title),
      items: data.items.map(input => {
        const person = record(input);
        return { name: text(person.name), role: text(person.role), description: optionalText(person.description) };
      }),
    };
  };
  const clients = (input: unknown): Clients | undefined => {
    if (input === undefined) return undefined;
    return { title: optionalText(record(input).title) };
  };
  const data = record(value);
  if (!Array.isArray(data.sections) || (data.format !== undefined && data.format !== 'discussion')) throw new Error('Invalid proposal content');
  return {
    summary: text(data.summary),
    format: data.format,
    title: optionalText(data.title),
    subtitle: optionalText(data.subtitle),
    sections: data.sections.map(input => {
      const section = record(input);
      if (section.layout !== undefined && section.layout !== 'framework' && section.layout !== 'metrics' && section.layout !== 'pillars' && section.layout !== 'team') throw new Error('Invalid proposal content');
      if (section.groups !== undefined && !Array.isArray(section.groups)) throw new Error('Invalid proposal content');
      if (section.layout === 'pillars' && (!Array.isArray(section.groups) || !section.groups.length ||
        section.groups.some(input => typeof record(input).target !== 'string'))) throw new Error('Invalid pillar links');
      return {
        title: text(section.title), body: text(section.body),
        id: anchor(section.id), icon: optionalText(section.icon), description: optionalText(section.description),
        decision: optionalText(section.decision), banner: optionalText(section.banner),
        footer: optionalText(section.footer), footerIcon: optionalText(section.footerIcon), layout: section.layout,
        people: people(section.people), clients: clients(section.clients),
        roadmap: roadmap(section.roadmap),
        groups: section.groups?.map(input => {
          const group = record(input);
          if (!Array.isArray(group.items)) throw new Error('Invalid proposal content');
          if (group.entries !== undefined && !Array.isArray(group.entries)) throw new Error('Invalid proposal content');
          return { title: text(group.title), items: group.items.map(text), icon: optionalText(group.icon),
            entries: group.entries?.map((input: unknown) => {
              const entry = record(input);
              return { title: text(entry.title), description: optionalText(entry.description), icon: optionalText(entry.icon) };
            }),
            description: optionalText(group.description), id: anchor(group.id), target: anchor(group.target) };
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

function workingPreview(item: Proposal): { content: Content; fileName: string } | null {
  const roots = [process.cwd(), join(__dirname, '..', '..', '..')];
  const candidates = [
    join(item.client, `${item.slug}.json`),
    `${item.client}-${item.slug}.json`,
    `${item.slug}.json`,
    `${item.slug}-discussion-paper.json`,
  ];
  for (const root of roots) {
    for (const candidate of candidates) {
      const file = join(root, '.preview-files', candidate);
      try {
        const content = parseProposalContent(JSON.parse(readFileSync(file, 'utf8')));
        return { content, fileName: file.split('/').pop() ?? candidate };
      } catch {
        // Use the catalogue preview when no valid working file is available.
      }
    }
  }
  return null;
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
    const working = preview && slug ? workingPreview(items[0]) : null;
    const content = slug ? (working?.content ?? (preview ? items[0].preview : stored?.content)) : undefined;
    const manage = slug && admin && items[0].viewerRole;
    return { preview, proposals, content, ...(working ? { workingPreviewFile: working.fileName } : {}),
      ...(manage ? { canManage: true } : {}),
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
