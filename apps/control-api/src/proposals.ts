import { Optional, Controller, ForbiddenException, Get, NotFoundException, Param, Req, ServiceUnavailableException } from '@nestjs/common';
import { ManagedIdentityCredential } from '@azure/identity';
import { ContainerClient } from '@azure/storage-blob';
import type { Request } from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { access, Identity } from './auth';

type Content = { summary: string; sections: { title: string; body: string }[] };
export type Proposal = { viewerRole?: string; client: string; name: string; slug: string; title: string; roles: string[]; preview: Content };
const catalogue: Proposal[] = parse(readFileSync(join(__dirname, 'proposals.yaml'), 'utf8'));

export function visibleProposals(entries: Proposal[], roles: string[], client?: string, slug?: string) {
  return entries.filter(item => (client === undefined || client === item.client) &&
    (slug === undefined || slug === item.slug) && Array.isArray(item.roles) &&
    item.roles.some(role => roles.includes(role)));
}

async function privateContent(item: Proposal): Promise<Content> {
  const url = process.env.PROPOSALS_CONTAINER_URL;
  const clientId = process.env.REFERENCE_IDENTITY_CLIENT_ID;
  if (!clientId || !url || !/^https:\/\/[a-z0-9]+\.blob\.core\.windows\.net\/[a-z0-9-]+$/.test(url)) {
    throw new ServiceUnavailableException();
  }
  try {
    const container = new ContainerClient(url, new ManagedIdentityCredential(clientId));
    const blob = container.getBlobClient(item.client + '/' + item.slug + '.json');
    const data = JSON.parse((await blob.downloadToBuffer()).toString('utf8'));
    if (typeof data.summary !== 'string' || !Array.isArray(data.sections)) throw new Error();
    return { summary: data.summary, sections: data.sections.map(({ title, body }: Content['sections'][number]) => {
      if (typeof title !== 'string' || typeof body !== 'string') throw new Error();
      return { title, body };
    }) };
  } catch {
    throw new ServiceUnavailableException('Proposal content unavailable');
  }
}

export class ProposalSource {
  entries = catalogue;
  read = privateContent;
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
    const content = slug ? (preview ? items[0].preview : await this.source.read(items[0])) : undefined;
    const manage = content && roles.includes('Proposals.Admin') && items[0].viewerRole;
    return { preview, proposals, content, ...(manage ? { canManage: true } : {}) };
  }
}
