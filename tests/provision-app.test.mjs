import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse } from 'yaml';

const root = new URL('../', import.meta.url);
const schema = JSON.parse(await readFile(new URL('../packages/application-manifest/schema.json', import.meta.url), 'utf8'));
const validate = new Ajv2020({ allErrors: true }).compile(schema);

function generate(id, name, parent) {
  return spawnSync(process.execPath, ['scripts/provision-app.mjs', id, name, parent], { cwd: root, encoding: 'utf8' });
}

test('local provisioning creates a Git repository with a valid manifest and independent build', async t => {
  const parent = await mkdtemp(join(tmpdir(), 'limestreet-provision-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const name = 'Team <Planning> & "Notes"';
  const result = generate('team-notes', name, parent);
  assert.equal(result.status, 0, result.stderr);
  const repository = join(parent, 'team-notes');
  assert.equal(execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim(), 'main');
  const manifest = parse(await readFile(join(repository, 'limestreet.yaml'), 'utf8'));
  assert.equal(validate(manifest), true, JSON.stringify(validate.errors));
  assert.deepEqual(manifest.metadata, { id: 'team-notes', name });
  assert.deepEqual(manifest.spec, { profile: 'experience', presentation: ['standalone'], requestedCapabilities: [] });

  const workspace = JSON.parse(await readFile(join(repository, 'studio.code-workspace'), 'utf8'));
  assert.deepEqual(workspace.folders, [{ path: '.' }]);
  const { tasks } = JSON.parse(await readFile(join(repository, '.vscode/tasks.json'), 'utf8'));
  assert.deepEqual(tasks.map(task => task.args), [
    ['ci', '--offline', '--no-audit', '--ignore-scripts'], ['run', 'build'],
  ]);
  assert.ok(tasks.every(task => task.command === 'npm' && task.options.cwd === '${workspaceFolder}' && !task.runOptions));
  const agents = await readFile(join(repository, 'AGENTS.md'), 'utf8');
  assert.match(agents, /npm run build/);
  assert.match(await readFile(join(repository, 'CLAUDE.md'), 'utf8'), /^@AGENTS\.md\s*$/);
  assert.match(await readFile(join(repository, '.github/copilot-instructions.md'), 'utf8'), /\.\.\/AGENTS\.md/);

  const npm = process.env.npm_execpath;
  if (npm) {
    for (const task of tasks) {
      execFileSync(process.execPath, [npm, ...task.args], { cwd: repository });
    }
  } else {
    execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: repository });
  }
  assert.deepEqual(await readdir(join(repository, 'dist')), ['index.html']);
  const built = await readFile(join(repository, 'dist/index.html'), 'utf8');
  assert.match(built, /<h1>Team &lt;Planning&gt; &amp; &quot;Notes&quot;<\/h1>/);
  assert.doesNotMatch(built, /\{\{APP_NAME\}\}/);

  const duplicate = generate('team-notes', 'Replacement', parent);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /choose a new repository directory/i);
  assert.deepEqual(parse(await readFile(join(repository, 'limestreet.yaml'), 'utf8')), manifest);
});

test('local provisioning rejects invalid inputs before creating a repository', async t => {
  const parent = await mkdtemp(join(tmpdir(), 'limestreet-provision-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  for (const [id, name] of [
    ['../escaped', 'Demo'],
    ['Bad ID', 'Demo'],
    ['demo', '   '],
    ['demo', 'One\nTwo'],
    ['demo', 'x'.repeat(121)],
  ]) {
    const result = generate(id, name, parent);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /invalid application manifest|application name/i);
  }
  assert.deepEqual(await readdir(parent), []);
});

test('local Business provisioning includes an independent runtime, lockfile and Studio tasks', async t => {
  const parent = await mkdtemp(join(tmpdir(), 'limestreet-business-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const args = ['scripts/provision-app.mjs', '--profile', 'business', 'business-test', 'Business Test', parent];
  execFileSync(process.execPath, args, { cwd: root });
  const repository = join(parent, 'business-test');
  const manifest = parse(await readFile(join(repository, 'limestreet.yaml'), 'utf8'));
  assert.equal(validate(manifest), true, JSON.stringify(validate.errors));
  assert.deepEqual(manifest.spec, { profile: 'business', presentation: ['standalone'], requestedCapabilities: [] });

  const pkg = JSON.parse(await readFile(join(repository, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(repository, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages[''].name, pkg.name);
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies);
  const { tasks } = JSON.parse(await readFile(join(repository, '.vscode/tasks.json'), 'utf8'));
  assert.deepEqual(tasks.map(task => task.args), [
    ['ci', '--no-audit', '--ignore-scripts'], ['run', 'build'], ['run', 'db:migrate'], ['start'],
  ]);
  const compose = parse(await readFile(join(repository, 'compose.yaml'), 'utf8'));
  assert.match(compose.services.postgres.ports[0], /^127\.0\.0\.1:/);
  assert.deepEqual((await readdir(join(repository, 'migrations'))).sort(), ['001_notes.sql', '002_sessions.sql']);
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: repository });
  assert.deepEqual((await readdir(join(repository, 'dist'))).sort(), ['app.js', 'index.html', 'styles.css']);
  assert.match(await readFile(join(repository, 'dist/index.html'), 'utf8'), /<h1>Business Test<\/h1>/);
  const invalid = spawnSync(process.execPath, [...args.slice(0, 2), 'intelligent', ...args.slice(3)], { cwd: root, encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /supported local profiles/i);
});
