import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile, link } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { renderAppTemplate, studioPaths } from './app-template.mjs';
import { HttpFailure, installationClient, jsonClient } from './github-app.mjs';

const accountPattern = /^[a-z0-9][a-z0-9-]{0,38}$/i;
const repositoryPattern = /^[a-z0-9][a-z0-9._-]{0,99}$/i;
const uuidPattern = /^[a-f0-9-]{36}$/;
const shaPattern = /^[a-f0-9]{40}$/;

async function lookup(request, path) {
  try {
    return await request(path);
  } catch (error) {
    if (error instanceof HttpFailure && error.status === 404) return null;
    throw error;
  }
}

async function readOperation(stateDirectory, key, expected) {
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 });
  const path = join(stateDirectory, key + '.json');
  const draft = path + '.' + randomUUID();
  try {
    await writeFile(draft, JSON.stringify({ ...expected, marker: randomUUID() }), { mode: 0o600, flag: 'wx', flush: true });
    try {
      await link(draft, path);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  } finally {
    await rm(draft, { force: true });
  }
  const operation = JSON.parse(await readFile(path, 'utf8'));
  if (!uuidPattern.test(operation.marker ?? '') ||
      Object.entries(expected).some(([field, value]) => operation[field] !== value)) {
    throw new Error('Provisioning request conflicts with the saved operation');
  }
  return operation.marker;
}

function verifyRepository(repository, fullName, description) {
  if (repository?.full_name?.toLowerCase() !== fullName || repository.private !== true ||
      repository.description !== description || repository.default_branch !== 'main') {
    throw new Error('Repository name is already in use or its provisioning identity has changed');
  }
}

function checkedSha(value) {
  if (typeof value !== 'string' || !shaPattern.test(value)) throw new Error('GitHub returned an invalid Git object ID');
  return value;
}

async function readMain(github, repo) {
  let retries = 0;
  while (true) {
    try {
      const ref = await github(repo + '/git/ref/heads/main');
      return checkedSha(ref.object?.sha);
    } catch (error) {
      // A repository can exist before GitHub finishes copying the template's main branch.
      if (!(error instanceof HttpFailure) || ![404, 409].includes(error.status) || retries === 5) throw error;
      await delay(250 * 2 ** retries++);
    }
  }
}

async function personalize(github, repo, desiredFiles, seedFiles) {
  const head = await readMain(github, repo);
  const baseFiles = [];
  const missingStudio = [];
  const paths = Object.keys(desiredFiles);
  const existing = await Promise.all(paths.map(async path => {
    const url = repo + '/contents/' + path + '?ref=' + head;
    const file = studioPaths.includes(path) ? await lookup(github, url) : await github(url);
    if (file === null) return null;
    if (file?.type !== 'file' || file.encoding !== 'base64' || typeof file.content !== 'string') {
      throw new Error('GitHub returned an invalid template file');
    }
    return Buffer.from(file.content, 'base64').toString('utf8');
  }));
  for (const [index, path] of paths.entries()) {
    const current = existing[index];
    if (studioPaths.includes(path)) {
      if (current === null) missingStudio.push(path);
      else if (current !== desiredFiles[path]) throw new Error('Repository contains customized Studio file: ' + path);
    } else {
      baseFiles.push({ path, current });
    }
  }

  const initialized = baseFiles.every(({ path, current }) => current === desiredFiles[path]);
  if (!initialized && baseFiles.some(({ path, current }) => seedFiles[path] !== current)) {
    throw new Error('Repository files differ from the expected Limestreet template');
  }
  const updates = initialized ? missingStudio : [...baseFiles.map(({ path }) => path), ...missingStudio];
  if (!updates.length) return;
  const baseTree = checkedSha((await github(repo + '/git/commits/' + head)).tree?.sha);
  const tree = checkedSha((await github(repo + '/git/trees', 'POST', {
    base_tree: baseTree,
    tree: updates.map(path => ({ path, content: desiredFiles[path], mode: '100644', type: 'blob' })),
  })).sha);
  const commit = checkedSha((await github(repo + '/git/commits', 'POST', {
    message: 'Initialize Limestreet application', tree, parents: [head],
  })).sha);
  await github(repo + '/git/refs/heads/main', 'PATCH', { sha: commit, force: false });
}

function matches(record, expected) {
  return Object.entries(expected).every(([key, value]) => record?.[key] === value);
}

export async function provisionGithubApp({ id, name, owner, templateOwner, templateRepository, stateDirectory,
  catalogueOrigin, clientId, installationId, privateKey, githubOrigin = 'https://api.github.com' }) {
  if (!accountPattern.test(owner ?? '') || !accountPattern.test(templateOwner ?? '') ||
      !repositoryPattern.test(templateRepository ?? '') || !/^[a-z0-9_.]+$/i.test(clientId ?? '') ||
      !/^\d+$/.test(installationId ?? '')) {
    throw new Error('Provide a GitHub App client ID, installation ID, destination owner, and template repository');
  }
  const local = new URL(catalogueOrigin);
  if (local.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(local.hostname) ||
      local.origin !== local.href.slice(0, -1)) {
    throw new Error('Use a loopback HTTP Control API origin for this operator command');
  }
  const { application, files } = await renderAppTemplate(id, name);
  const { files: seedFiles } = await renderAppTemplate('template-experience', 'Limestreet Experience Template');
  const destinationOwner = owner.toLowerCase();
  const template = templateOwner.toLowerCase() + '/' + templateRepository.toLowerCase();
  const fullName = destinationOwner + '/' + id;
  if (template === fullName) throw new Error('Choose a destination different from the template repository');
  const record = { ...application, repositoryUrl: 'https://github.com/' + fullName };

  const catalogue = jsonClient(local, 'Control API', { origin: local.origin });
  const findRecord = async () => (await catalogue('/api/v1/apps')).find(app => app.id === id);
  const existing = await findRecord();
  if (existing && !matches(existing, record)) throw new Error('Application ID already exists in the catalogue');

  const marker = await readOperation(stateDirectory, destinationOwner + '--' + id, {
    fullName, template, name: application.name, catalogueOrigin: local.origin,
  });
  const description = 'Limestreet application (' + marker + ')';
  const github = await installationClient(githubOrigin, clientId, installationId, privateKey);
  const repo = '/repos/' + fullName;
  let repository = await lookup(github, repo);
  if (!repository) {
    if (existing) throw new Error('Catalogue entry exists but its repository could not be verified');
    try {
      await github('/repos/' + template + '/generate', 'POST', {
        owner: destinationOwner, name: id, description, private: true, include_all_branches: false,
      });
    } catch (error) {
      if (!(error instanceof HttpFailure) || error.status !== 422) throw error;
      repository = await lookup(github, repo);
      if (!repository) throw error;
    }
    repository ??= await lookup(github, repo);
  }
  verifyRepository(repository, fullName, description);
  if (existing) return record;
  await personalize(github, repo, files, seedFiles);

  try {
    await catalogue('/api/v1/apps', 'POST', record);
  } catch (error) {
    if (!(error instanceof HttpFailure) || error.status !== 409 || !matches(await findRecord(), record)) throw error;
  }
  return record;
}
