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

test('static release promotion is idempotent and rollback restores the previous commit', async () => {
  const { nextPointer, pointerPage, validateArtifact } = await import('../scripts/reference-release.mjs');
  const first = 'a'.repeat(40);
  const second = 'b'.repeat(40);
  const initial = nextPointer(null, 'promote', first);
  const promoted = nextPointer(initial, 'promote', second);
  assert.deepEqual(promoted, { current: second, previous: first });
  assert.equal(nextPointer(promoted, 'promote', second), promoted);
  assert.deepEqual(nextPointer(promoted, 'rollback'), { current: first, previous: second });
  assert.match(pointerPage(first), new RegExp('/preview/' + first + '/index.html'));
  assert.throws(() => nextPointer(initial, 'rollback'), /no previous release/i);
  assert.throws(() => pointerPage('https://elsewhere.example/'), /commit SHA/);
  assert.throws(() => validateArtifact({ schemaVersion: 1, applicationId: 'discussion-studio' }, Buffer.from('invalid')),
    /metadata does not match/);
});
