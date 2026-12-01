import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { renderAppTemplate, studioPaths } from '../scripts/app-template.mjs';
import { provisionGithubApp } from '../scripts/github-provisioning.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const head = 'a'.repeat(40);
const baseTree = 'b'.repeat(40);
const tree = 'c'.repeat(40);
const commit = 'd'.repeat(40);
const token = 'synthetic-installation-token';

async function fixture(t, { includeStudio = false } = {}) {
  const { files: seed } = await renderAppTemplate('template-experience', 'Limestreet Experience Template');
  if (!includeStudio) for (const path of studioPaths) delete seed[path];
  const state = {
    repository: null, record: null, files: seed, pendingFiles: null, ref: head,
    registrations: 0, creations: 0, updates: 0, loseCreateResponse: false, failRegistration: false,
    branchConflicts: 0,
    errors: [],
  };
  const server = createServer(async (incoming, response) => {
    const reply = (code, value) => {
      response.writeHead(code, { 'content-type': 'application/json' });
      response.end(JSON.stringify(value));
    };
    try {
      const path = new URL(incoming.url, 'http://127.0.0.1').pathname;
      const method = incoming.method;
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
      if (path === '/api/v1/apps') {
        assert.equal(incoming.headers.authorization, undefined);
        if (method === 'GET') return reply(200, state.record ? [state.record] : []);
        assert.equal(method, 'POST');
        state.registrations++;
        if (state.failRegistration) {
          state.failRegistration = false;
          return reply(503, {});
        }
        if (state.record) return reply(409, {});
        state.record = body;
        return reply(201, body);
      }
      if (path === '/app/installations/42/access_tokens') {
        assert.equal(method, 'POST');
        const [header, payload, signature] = incoming.headers.authorization.slice(7).split('.');
        assert.equal(JSON.parse(Buffer.from(header, 'base64url')).alg, 'RS256');
        assert.equal(JSON.parse(Buffer.from(payload, 'base64url')).iss, 'Iv1.fixture');
        assert.ok(verify('RSA-SHA256', Buffer.from(header + '.' + payload), publicKey, Buffer.from(signature, 'base64url')));
        return reply(201, { token });
      }
      assert.equal(incoming.headers.authorization, 'Bearer ' + token);
      if (path === '/repos/example/templates/generate') {
        assert.equal(method, 'POST');
        assert.deepEqual(body, {
          owner: 'example', name: 'team-notes', description: body.description, private: true, include_all_branches: false,
        });
        if (state.repository) return reply(422, {});
        state.creations++;
        state.repository = {
          full_name: 'example/team-notes', description: body.description, private: true, default_branch: 'main',
        };
        if (state.loseCreateResponse) {
          state.loseCreateResponse = false;
          return incoming.socket.destroy();
        }
        return reply(201, state.repository);
      }
      const route = path.replace('/repos/example/team-notes', '');
      if (!route && method === 'GET') return reply(state.repository ? 200 : 404, state.repository);
      if (route === '/git/ref/heads/main') {
        if (state.branchConflicts > 0) {
          state.branchConflicts--;
          return reply(409, {});
        }
        return reply(200, { object: { sha: state.ref } });
      }
      if (route.startsWith('/contents/')) {
        const content = state.files[route.slice('/contents/'.length)];
        if (content === undefined) return reply(404, {});
        return reply(200, { type: 'file', encoding: 'base64', content: Buffer.from(content).toString('base64') });
      }
      if (route === '/git/commits/' + head) return reply(200, { tree: { sha: baseTree } });
      if (route === '/git/trees' && method === 'POST') {
        assert.equal(body.base_tree, baseTree);
        state.pendingFiles = Object.fromEntries(body.tree.map(({ path, content }) => [path, content]));
        return reply(201, { sha: tree });
      }
      if (route === '/git/commits' && method === 'POST') {
        assert.equal(body.tree, tree);
        assert.deepEqual(body.parents, [head]);
        return reply(201, { sha: commit });
      }
      if (route === '/git/refs/heads/main' && method === 'PATCH') {
        assert.deepEqual(body, { sha: commit, force: false });
        state.updates++;
        state.ref = commit;
        state.files = { ...state.files, ...state.pendingFiles };
        return reply(200, {});
      }
      throw new Error('Unexpected fixture route ' + method + ' ' + path);
    } catch (error) {
      state.errors.push(error);
      reply(500, {});
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const stateDirectory = await mkdtemp(join(tmpdir(), 'limestreet-github-'));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(stateDirectory, { recursive: true, force: true });
    assert.deepEqual(state.errors, []);
  });
  return {
    state,
    config: {
      id: 'team-notes', name: 'Team Notes', owner: 'Example', templateOwner: 'Example', templateRepository: 'templates',
      clientId: 'Iv1.fixture', installationId: '42', privateKey, stateDirectory,
      githubOrigin: origin, catalogueOrigin: origin,
    },
  };
}

test('GitHub provisioning resumes after an ambiguous creation and failed catalogue write', async t => {
  const { state, config } = await fixture(t);
  state.loseCreateResponse = true;
  state.failRegistration = true;
  await assert.rejects(provisionGithubApp(config), /GitHub request failed/);
  await assert.rejects(provisionGithubApp(config), /Control API returned HTTP 503/);
  const registered = await provisionGithubApp(config);
  assert.deepEqual(registered, {
    id: 'team-notes', name: 'Team Notes', profile: 'experience', repositoryUrl: 'https://github.com/example/team-notes',
  });
  assert.deepEqual(await provisionGithubApp(config), registered);
  assert.deepEqual(state.record, registered);
  assert.equal(state.creations, 1);
  assert.equal(state.updates, 1);
  assert.equal(state.registrations, 2);
  assert.deepEqual(state.files, (await renderAppTemplate(config.id, config.name)).files);
});

test('GitHub provisioning refuses unrelated repositories and existing catalogue IDs', async t => {
  const { state, config } = await fixture(t);
  state.repository = { full_name: 'example/team-notes', private: true, description: 'Unrelated', default_branch: 'main' };
  await assert.rejects(provisionGithubApp(config), /repository name is already in use/i);
  state.repository = null;
  state.record = { id: 'team-notes', name: 'Team Notes', profile: 'experience' };
  await assert.rejects(provisionGithubApp(config), /application ID already exists/i);
  assert.equal(state.creations + state.updates + state.registrations, 0);
});

test('GitHub provisioning rejects an unexpected template snapshot before writing', async t => {
  const { state, config } = await fixture(t);
  state.files = { ...state.files, 'src/index.html': '<html>Different template</html>' };
  await assert.rejects(provisionGithubApp(config), /differ from the expected Limestreet template/);
  assert.equal(state.updates + state.registrations, 0);
});

test('GitHub provisioning waits for the template main branch without creating another repository', async t => {
  const { state, config } = await fixture(t, { includeStudio: true });
  state.branchConflicts = 2;
  const record = await provisionGithubApp(config);
  assert.equal(state.branchConflicts, 0);
  assert.equal(state.creations, 1);
  assert.equal(state.updates, 1);
  assert.deepEqual(state.record, record);
});

test('GitHub provisioning preserves customized Studio instructions', async t => {
  const { state, config } = await fixture(t);
  const custom = '# Project-specific agent instructions';
  state.files['AGENTS.md'] = custom;
  await assert.rejects(provisionGithubApp(config), /customized Studio file: AGENTS\.md/);
  assert.equal(state.files['AGENTS.md'], custom);
  assert.equal(state.updates + state.registrations, 0);
});
