import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('reference release packages only the standalone page and verifies its digest and source', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'limestreet-release-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'release');
  const root = new URL('../', import.meta.url);
  const args = ['scripts/build-reference-release.mjs', output];
  execFileSync(process.execPath, args, { cwd: root });

  const files = await readdir(join(output, 'site'));
  assert.deepEqual(files, ['index.html']);
  const page = await readFile(join(output, 'site', 'index.html'));
  const release = JSON.parse(await readFile(join(output, 'release.json'), 'utf8'));
  assert.deepEqual(release, {
    schemaVersion: 1,
    applicationId: 'discussion-studio',
    sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    files: { 'index.html': { sha256: createHash('sha256').update(page).digest('hex') } },
  });
  assert.deepEqual(page, await readFile(new URL('examples/discussion-studio/index.html', root)));
  assert.throws(() => execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' }));
});
