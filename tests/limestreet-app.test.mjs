import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { install } from '../packages/limestreet-app/bin/limestreet-app.mjs';

const skill = new URL('../packages/limestreet-app/skills/limestreet-app/SKILL.md', import.meta.url);

test('limestreet-app installs, updates and scopes the agent skill', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'limestreet-app-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const expected = await readFile(skill, 'utf8');
  assert.match(expected, /^---\nname: limestreet-app\ndescription: .+\n---\n/);

  const [first] = await install({ dir });
  assert.deepEqual(first, { agent: 'agents', target: join(dir, '.agents/skills/limestreet-app/SKILL.md'), state: 'installed' });
  assert.equal(await readFile(first.target, 'utf8'), expected);

  await writeFile(first.target, 'stale');
  const all = await install({ dir, agent: 'all' });
  assert.deepEqual(all.map(result => [result.agent, result.state]), [['agents', 'updated'], ['copilot', 'installed'], ['claude', 'installed']]);
  assert.deepEqual((await install({ dir, agent: 'all' })).map(result => result.state), ['unchanged', 'unchanged', 'unchanged']);

  const [personal] = await install({ agent: 'copilot', global: true, home: dir, dir: '/unused' });
  assert.equal(personal.target, join(dir, '.copilot/skills/limestreet-app/SKILL.md'));

  await assert.rejects(install({ dir, agent: 'cursor' }), /Unknown agent "cursor"/);
});
