import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nextPointer, pointerPage, previewPath, requireCommit, sha256, validateArtifact } from './reference-release.mjs';

const [action, input] = process.argv.slice(2);
if (!(action === 'preview' || action === 'promote' || action === 'rollback' || action === 'status') ||
    ((action === 'preview' || action === 'promote') !== !!input)) {
  throw new Error('Usage: deploy-reference-release.mjs preview <artifact-dir> | promote <commit> | rollback | status');
}
const { AZURE_SUBSCRIPTION, AZURE_RESOURCE_GROUP, AZURE_STORAGE_ACCOUNT } = process.env;
if (!AZURE_SUBSCRIPTION || !AZURE_RESOURCE_GROUP || !AZURE_STORAGE_ACCOUNT) {
  throw new Error('Set AZURE_SUBSCRIPTION, AZURE_RESOURCE_GROUP and AZURE_STORAGE_ACCOUNT for the static preview');
}

function az(args, output = 'json') {
  return execFileSync('az', [...args, '--subscription', AZURE_SUBSCRIPTION, '--only-show-errors', '-o', output],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

const origin = new URL(az(['storage', 'account', 'show', '-g', AZURE_RESOURCE_GROUP, '-n', AZURE_STORAGE_ACCOUNT,
  '--query', 'primaryEndpoints.web'], 'tsv'));
const container = ['--account-name', AZURE_STORAGE_ACCOUNT, '--auth-mode', 'login', '--container-name', '$web'];

function blob(name) {
  const target = [...container, '--name', name];
  const exists = JSON.parse(az(['storage', 'blob', 'exists', ...target])).exists;
  return exists ? JSON.parse(az(['storage', 'blob', 'show', ...target])) : null;
}

function upload(name, file, cacheControl, conditions, metadata) {
  az(['storage', 'blob', 'upload', ...container, '--name', name, '--file', file,
    '--content-type', 'text/html; charset=utf-8', '--content-cache-control', cacheControl,
    '--no-progress', ...conditions, '--metadata', ...metadata], 'none');
}

async function verifyPreview(commit, expectedDigest) {
  const path = previewPath(commit);
  const recordedDigest = blob(path)?.metadata?.sha256;
  if (!/^[0-9a-f]{64}$/.test(recordedDigest ?? '') ||
      (expectedDigest && expectedDigest !== recordedDigest)) {
    throw new Error('Release does not exist or its stored digest differs: ' + commit);
  }
  const url = new URL(path, origin);
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!response.ok || sha256(Buffer.from(await response.arrayBuffer())) !== recordedDigest) {
    throw new Error('Hosted preview did not match its digest: ' + commit);
  }
  return url.href;
}

async function publish(directory) {
  const file = join(directory, 'site', 'index.html');
  const release = JSON.parse(await readFile(join(directory, 'release.json'), 'utf8'));
  const page = await readFile(file);
  const commit = validateArtifact(release, page);
  const path = previewPath(commit);
  const digest = sha256(page);
  if (!blob(path)) {
    upload(path, file, 'public, max-age=31536000, immutable',
      ['--overwrite', 'false', '--if-none-match', '*'], ['sha256=' + digest]);
  }
  console.log(await verifyPreview(commit, digest));
}

async function movePointer(action, input) {
  const existing = blob('index.html');
  if (existing && !existing.properties?.etag) throw new Error('Live pointer has no ETag');
  const current = existing ? {
    current: requireCommit(existing.metadata?.current),
    previous: existing.metadata?.previous ? requireCommit(existing.metadata.previous) : null,
  } : null;
  const next = nextPointer(current, action, input);
  await verifyPreview(next.current);
  if (next !== current) {
    const directory = await mkdtemp(join(tmpdir(), 'limestreet-pointer-'));
    try {
      const file = join(directory, 'index.html');
      await writeFile(file, pointerPage(next.current));
      const conditions = existing ? ['--overwrite', 'true', '--if-match', existing.properties.etag]
        : ['--overwrite', 'false', '--if-none-match', '*'];
      const metadata = ['current=' + next.current, 'action=' + action];
      if (next.previous) metadata.push('previous=' + next.previous);
      upload('index.html', file, 'no-store', conditions, metadata);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    syncEdgeRewrite(next.current);
  }
  console.log(JSON.stringify({ url: origin.href, ...next }, null, 2));
}

function syncEdgeRewrite(commit) {
  const { AZURE_FRONTDOOR_PROFILE, AZURE_FRONTDOOR_RULESET } = process.env;
  if (!AZURE_FRONTDOOR_PROFILE || !AZURE_FRONTDOOR_RULESET) return;
  az(['afd', 'rule', 'update', '-g', AZURE_RESOURCE_GROUP, '--profile-name', AZURE_FRONTDOOR_PROFILE,
    '--rule-set-name', AZURE_FRONTDOOR_RULESET, '--rule-name', 'rewritestudio',
    '--set', 'actions[0].parameters.destination=/' + previewPath(commit)], 'none');
}

if (action === 'preview') await publish(input);
else if (action === 'status') {
  console.log(JSON.stringify({ url: origin.href, pointer: blob('index.html')?.metadata ?? null }, null, 2));
} else await movePointer(action, input);
