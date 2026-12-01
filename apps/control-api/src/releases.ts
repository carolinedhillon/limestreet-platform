import { createHash } from 'node:crypto';
import {
  BadRequestException, Body, ConflictException, Controller, Get, Inject, Injectable,
  NotFoundException, Post, ServiceUnavailableException,
} from '@nestjs/common';
import { access } from './auth';

export const RELEASE_STORE = Symbol('release-store');
const commitPattern = /^[0-9a-f]{40}$/;
const digestPattern = /^[0-9a-f]{64}$/;

export type Pointer = { current: string; previous: string | null };
export type ReleaseAction = 'promote' | 'rollback';
export type ReleaseObject = {
  name: string;
  etag: string;
  modifiedAt: string;
  metadata: Record<string, string>;
  version?: string;
};
export interface ReleaseStore {
  origin: URL;
  list(prefix: string, versions: boolean): AsyncIterable<ReleaseObject>;
  info(path: string): Promise<ReleaseObject | null>;
  page(path: string, etag: string): Promise<Buffer>;
  writePointer(page: string, metadata: Record<string, string>, etag: string | null): Promise<void>;
}

export function commitId(value: unknown): value is string {
  return typeof value === 'string' && commitPattern.test(value);
}

function previewPath(commit: string) {
  return 'preview/' + commit + '/index.html';
}

function readPointer(metadata: Record<string, string>): Pointer | null {
  const { current, previous } = metadata;
  if (!commitId(current) || (previous !== undefined && !commitId(previous))) return null;
  return { current, previous: previous ?? null };
}

function historyEntry(item: ReleaseObject) {
  const state = readPointer(item.metadata);
  if (!state) return null;
  const action = item.metadata.action;
  return {
    id: item.version ?? item.etag, at: item.version ?? item.modifiedAt, ...state,
    action: action === 'promote' || action === 'rollback' ? action : 'pointer',
  };
}

function pointerDocument(commit: string) {
  const path = '/' + previewPath(commit);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${path}">
<title>Discussion Studio</title>
<p><a href="${path}">Open Discussion Studio</a></p>
</html>
`;
}

@Injectable()
export class Publishing {
  constructor(@Inject(RELEASE_STORE) private readonly store: ReleaseStore | null) {}

  async check() {
    if (!this.store) return { status: 'disabled' as const, live: null };
    try {
      const head = await this.store.info('index.html');
      const pointer = head && readPointer(head.metadata);
      if (head && !pointer) return { status: 'unavailable' as const, live: null };
      return { status: 'healthy' as const, live: head && pointer ? { commit: pointer.current, at: head.modifiedAt } : null };
    } catch {
      return { status: 'unavailable' as const, live: null };
    }
  }

  async status() {
    if (!this.store) return { enabled: false as const };
    const store = this.store;
    const head = await store.info('index.html');
    const pointer = head && readPointer(head.metadata);
    if (head && !pointer) throw new ServiceUnavailableException('The live release pointer is invalid');
    const previews = [];
    for await (const item of store.list('preview/', false)) {
      const match = /^preview\/([0-9a-f]{40})\/index\.html$/.exec(item.name);
      if (!match || !digestPattern.test(item.metadata.sha256 ?? '')) continue;
      previews.push({ commit: match[1], url: new URL(item.name, store.origin).href, at: item.modifiedAt });
    }
    const history = [];
    for await (const item of store.list('index.html', true)) {
      if (item.name !== 'index.html') continue;
      const event = historyEntry(item);
      if (event) history.push(event);
    }
    const current = head && historyEntry(head);
    if (current && !history.some(event => event.id === current.id)) history.push(current);
    return {
      enabled: true as const, liveUrl: store.origin.href, pointer,
      previews: previews.sort((a, b) => b.at.localeCompare(a.at)),
      history: history.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20),
    };
  }

  async change(action: ReleaseAction, requested: unknown, expectedCurrent: unknown) {
    if (!commitId(requested) || (expectedCurrent !== null && !commitId(expectedCurrent))) {
      throw new BadRequestException('Expected a release commit and the current release');
    }
    if (!this.store) throw new ServiceUnavailableException('Release storage is not configured');
    const head = await this.store.info('index.html');
    const pointer = head && readPointer(head.metadata);
    if (head && !pointer) throw new ServiceUnavailableException('The live release pointer is invalid');
    if ((pointer?.current ?? null) !== expectedCurrent || (action === 'rollback' && pointer?.previous !== requested)) {
      throw new ConflictException('Live release changed. Refresh the list before confirming.');
    }
    const commit = requested;
    const path = previewPath(commit);
    const preview = await this.store.info(path);
    const digest = preview?.metadata.sha256;
    if (!preview || !digest || !digestPattern.test(digest)) throw new NotFoundException('Release preview unavailable');
    const actual = createHash('sha256').update(await this.store.page(path, preview.etag)).digest('hex');
    if (actual !== digest) throw new ConflictException('Release content failed integrity verification');
    if (pointer?.current === commit) return pointer;

    const previous = pointer?.current ?? null;
    const metadata: Record<string, string> = { current: commit, action };
    if (previous) metadata.previous = previous;
    await this.store.writePointer(pointerDocument(commit), metadata, head?.etag ?? null);
    return { current: commit, previous };
  }
}

@Controller('api/v1/releases')
export class ReleasesController {
  constructor(private readonly publishing: Publishing) {}

  @access('catalogue:read')
  @Get()
  status() {
    return this.publishing.status();
  }

  @access('release:publish')
  @Post('promote')
  promote(@Body() body: { commit?: unknown; expectedCurrent?: unknown } | null) {
    return this.publishing.change('promote', body?.commit, body?.expectedCurrent);
  }

  @access('release:publish')
  @Post('rollback')
  rollback(@Body() body: { commit?: unknown; expectedCurrent?: unknown } | null) {
    return this.publishing.change('rollback', body?.commit, body?.expectedCurrent);
  }
}
