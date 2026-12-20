import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Optional, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { access, Identity } from './auth';
import { AccessManagement, validateAssignment } from './access-management';
import { ProposalSource } from './proposals';

type Row = { id: string; name: string; email: string | null; role: string | null; principalType: string };
const samples = [
  { name: 'Alex Morgan', email: 'alex@example.test' },
  { name: 'Sam Lee', email: 'sam@example.test' },
];

@Controller('api/v1/proposals/:client/:slug/access')
export class ProposalAccessController {
  private readonly previews = new Map<string, Row[]>();
  constructor(private readonly identity: Identity, private readonly manager: AccessManagement,
    @Optional() private readonly source: ProposalSource = new ProposalSource()) {}

  private resource(params: Record<string, string>) {
    const item = this.source.entries.find(p => p.client === params.client && p.slug === params.slug);
    const role = item?.viewerRole;
    if (!item || !role || !item.roles.includes(role) || role === 'Proposals.Admin' ||
        this.source.entries.some(p => p !== item && p.roles.includes(role))) throw new NotFoundException();
    const path = '/proposals/' + item.client + '/' + item.slug;
    if (this.identity.mode === 'local' && !this.previews.has(path)) {
      this.previews.set(path, [
        { ...samples[0], id: randomUUID(), role, principalType: 'User' },
        { id: randomUUID(), name: 'Sample administrator', email: null, role: 'Proposals.Admin', principalType: 'User' },
      ]);
    }
    return { item, role, path, preview: this.previews.get(path) };
  }

  @Get()
  @access('proposal-admin')
  async list(@Param() params: Record<string, string>) {
    const { item, role, preview } = this.resource(params);
    const rows = preview ?? await this.manager.proposalAssignments(await this.manager.proposalApplication());
    return rows.filter(row => row.role && item.roles.includes(row.role)).map(row => ({
      name: row.name, email: row.email, type: row.principalType, role: row.role,
      direct: row.role === role,
      ...(row.role === role && row.principalType === 'User' ? { id: row.id } : {}),
    }));
  }

  @Get('people')
  @access('proposal-admin')
  search(@Param() params: Record<string, string>, @Query('q') term: string) {
    const { preview } = this.resource(params);
    if (typeof term !== 'string' || term.trim().length < 3) throw new BadRequestException();
    return preview ? samples.filter(p => (p.name + ' ' + p.email).toLowerCase().includes(term.trim().toLowerCase()))
      : this.manager.searchPeople(term.trim());
  }

  @Post()
  @access('proposal-admin')
  async grant(@Param() params: Record<string, string>, @Req() req: Request, @Body() body: Record<string, unknown>) {
    const { role, path, preview } = this.resource(params);
    if (!body || Object.keys(body).some(k => !['email', 'invite'].includes(k))) throw new BadRequestException();
    const appId = preview ? 'preview' : await this.manager.proposalApplication();
    const data = validateAssignment({ email: body.email, invite: body.invite, appId, roles: [role] }, [appId]);
    if (preview) {
      if (preview.some(row => row.email === data.email)) return { added: false };
      const person = samples.find(p => p.email === data.email);
      if (!person && !data.invite) throw new NotFoundException({ code: 'user-not-found' });
      preview.push({ id: randomUUID(), name: person?.name ?? data.email, email: data.email, role, principalType: 'User' });
      return { added: true, invited: !person };
    }
    const result = await this.manager.assign(this.identity.actor(req), data,
      { application: appId, redirect: this.identity.hubOrigin(req) + path });
    return { added: !!result.added.length, invited: result.invited };
  }

  @Delete(':id')
  @access('proposal-admin')
  async remove(@Param() params: Record<string, string>, @Req() req: Request) {
    const { role, preview } = this.resource(params);
    if (preview) {
      const index = preview.findIndex(row => row.id === params.id && row.role === role);
      if (index < 0) throw new ForbiddenException();
      preview.splice(index, 1);
      return { removed: true };
    }
    return this.manager.remove(this.identity.actor(req), await this.manager.proposalApplication(), params.id, role);
  }
}
