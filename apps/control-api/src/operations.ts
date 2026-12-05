import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Controller, Get, Header, Post } from '@nestjs/common';
import { access, Identity } from './auth';
import { articlesFolderId, GoogleDriveClient } from './google-drive';
import { Registry } from './registry';
import { commitId, Publishing } from './releases';

type Build = { kind: 'checkout' | 'artifact' | 'unknown'; commit: string | null; dirty: boolean | null; builtAt: string | null };

function buildInfo(): Build {
  const root = resolve(__dirname, '../../..');
  const manifest = resolve(root, 'deploy/release.json');
  const unknown: Build = { kind: 'unknown', commit: null, dirty: null, builtAt: null };
  try {
    if (existsSync(manifest)) {
      const record = JSON.parse(readFileSync(manifest, 'utf8'));
      return {
        kind: 'artifact',
        commit: commitId(record.commit) ? record.commit : null,
        dirty: typeof record.dirty === 'boolean' ? record.dirty : null,
        builtAt: timestamp(record.builtAt),
      };
    }
    if (existsSync(resolve(root, '.git'))) {
      const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      const commit = git('rev-parse', 'HEAD');
      return { kind: 'checkout', commit: commitId(commit) ? commit : null, dirty: Boolean(git('status', '--porcelain')), builtAt: null };
    }
  } catch {
    // Build provenance is optional for standalone API processes.
  }
  return unknown;
}

function timestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return null;
  return Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

@Controller('api/v1/operations')
export class OperationsController {
  private readonly build = buildInfo();
  private readonly startedAt = new Date(performance.timeOrigin).toISOString();
  private readonly revision = /^[a-zA-Z0-9_.-]{1,128}$/.test(process.env.LIMESTREET_REVISION ?? '')
    ? process.env.LIMESTREET_REVISION
    : null;
  private readonly deployedAt = timestamp(process.env.LIMESTREET_DEPLOYED_AT);

  constructor(
    private readonly registry: Registry,
    private readonly identity: Identity,
    private readonly publishing: Publishing,
    private readonly google: GoogleDriveClient,
  ) {}

  @access('catalogue:read')
  @Get()
  @Header('Cache-Control', 'no-store')
  async status() {
    const [registry, releaseStorage] = await Promise.all([this.registry.check(), this.publishing.check()]);
    return {
      checkedAt: new Date().toISOString(),
      authMode: this.identity.mode,
      registry,
      releaseStorage,
      deployment: { ...this.build, startedAt: this.startedAt, revision: this.revision, deployedAt: this.deployedAt },
    };
  }

  // Read-only: confirms the Drive key and articles folder without creating or changing files.
  @access('catalogue:register')
  @Post('drive-test')
  @Header('Cache-Control', 'no-store')
  async driveTest() {
    const folderId = articlesFolderId();
    const [serviceAccount, folder] = await Promise.all([this.google.serviceAccountEmail(), this.google.checkArticlesFolder(folderId)]);
    return { checkedAt: new Date().toISOString(), serviceAccount, ...folder };
  }
}
