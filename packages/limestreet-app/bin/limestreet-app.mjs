#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const skillName = 'limestreet-app';
const source = fileURLToPath(new URL('../skills/' + skillName + '/SKILL.md', import.meta.url));

// Project and personal skill folders that each agent reads.
export const agentFolders = {
  agents: { project: '.agents/skills', personal: '.agents/skills', label: 'Copilot in VS Code, Codex and other agents' },
  copilot: { project: '.github/skills', personal: '.copilot/skills', label: 'GitHub Copilot' },
  claude: { project: '.claude/skills', personal: '.claude/skills', label: 'Claude Code' },
};

const usage = `Usage: npx limestreet-app [--agent <agents|copilot|claude|all>] [--global] [--dir <project>]

Installs the limestreet-app agent skill so your coding agent can set up,
run and deploy Limestreet applications.

  --agent   Where to install (default: agents)
              agents   .agents/skills  Copilot in VS Code, Codex and other agents
              copilot  .github/skills  GitHub Copilot
              claude   .claude/skills  Claude Code
              all      every folder above
  --global  Install into your home directory instead of the project
  --dir     Project directory (default: the current directory)
  --help    Show this help`;

export async function install({ agent = 'agents', global = false, dir = process.cwd(), home = homedir() } = {}) {
  const agents = agent === 'all' ? Object.keys(agentFolders) : [agent];
  for (const name of agents) {
    if (!Object.hasOwn(agentFolders, name)) throw new Error('Unknown agent "' + agent + '". Use agents, copilot, claude or all.');
  }
  const skill = await readFile(source, 'utf8');
  const results = [];
  for (const name of agents) {
    const folder = agentFolders[name][global ? 'personal' : 'project'];
    const target = join(resolve(global ? home : dir), folder, skillName, 'SKILL.md');
    const current = await readFile(target, 'utf8').catch(() => null);
    const state = current === skill ? 'unchanged' : current === null ? 'installed' : 'updated';
    if (state !== 'unchanged') {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, skill);
    }
    results.push({ agent: name, target, state });
  }
  return results;
}

async function main(args) {
  const { values } = parseArgs({
    args,
    options: {
      agent: { type: 'string', default: 'agents' },
      global: { type: 'boolean', default: false },
      dir: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const results = await install({ agent: values.agent, global: values.global, dir: values.dir });
  for (const { agent, target, state } of results) {
    const shown = values.global ? target : relative(process.cwd(), target) || target;
    const verb = state === 'unchanged' ? 'Already up to date' : state === 'updated' ? 'Updated' : 'Installed';
    console.log(verb + ' for ' + agentFolders[agent].label + ': ' + shown);
  }
  console.log('\nAsk your agent to use the limestreet-app skill, or paste the agent prompt from the app\'s setup page in the Limestreet Hub.');
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message + '\n\n' + usage);
    process.exitCode = 1;
  });
}
