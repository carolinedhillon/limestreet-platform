import { readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse, stringify } from 'yaml';

const experienceTemplate = new URL('../templates/static-experience/', import.meta.url);
const businessTemplate = new URL('../templates/business/', import.meta.url);
export const studioPaths = Object.freeze([
  'studio.code-workspace', '.vscode/tasks.json', 'AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md',
]);
const schemaUrl = new URL('../packages/application-manifest/schema.json', import.meta.url);
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const json = value => JSON.stringify(value, null, 2) + '\n';

// Repositories generated before ADR 0021 declare spec.profile instead of spec.backend.
export function manifestBackend(manifest) {
  const spec = manifest?.spec;
  if (typeof spec?.backend === 'boolean') return spec.backend;
  if (spec?.profile === 'experience') return false;
  if (spec?.profile === 'business') return true;
  return undefined;
}

export async function renderAppTemplate(id, displayName, { backend = false } = {}) {
  if (typeof backend !== 'boolean') throw new Error('backend must be true or false');
  const template = backend ? businessTemplate : experienceTemplate;
  const name = displayName.trim();
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/u.test(name)) {
    throw new Error('Application name must be a single line of text up to 120 characters');
  }

  const manifest = stringify({
    apiVersion: 'limestreet.io/v1alpha1',
    kind: 'Application',
    metadata: { id, name },
    spec: { backend, presentation: ['standalone'], requestedCapabilities: [] },
  });
  const schema = JSON.parse(await readFile(schemaUrl, 'utf8'));
  const ajv = new Ajv2020({ allErrors: true });
  if (!ajv.validate(schema, parse(manifest))) throw new Error('Invalid application manifest: ' + ajv.errorsText());

  const packageMetadata = {
    name: 'limestreet-app-' + id,
    version: '0.1.0',
    engines: { node: '>=22.12 <23' },
  };
  const html = await readFile(new URL('src/index.html', template), 'utf8');
  const studioFiles = Object.fromEntries(await Promise.all(studioPaths.map(async path => {
    const base = path === '.vscode/tasks.json' || path === 'AGENTS.md' ? template : experienceTemplate;
    return [path, await readFile(new URL(path, base), 'utf8')];
  })));
  const packageJson = { ...packageMetadata, private: true, scripts: { build: 'node scripts/build.mjs' } };
  const lockfile = {
    name: packageMetadata.name, version: packageMetadata.version, lockfileVersion: 3,
    requires: true, packages: { '': packageMetadata },
  };
  const files = {};
  if (backend) {
    const dependencies = JSON.parse(await readFile(new URL('package.json', template), 'utf8'));
    const locked = JSON.parse(await readFile(new URL('package-lock.json', template), 'utf8'));
    Object.assign(packageJson, { scripts: dependencies.scripts, dependencies: dependencies.dependencies });
    Object.assign(lockfile, { packages: { ...locked.packages, '': { ...locked.packages[''], name: packageMetadata.name } } });
    for (const path of ['src/app.js', 'src/styles.css', '.env.example', 'compose.yaml', 'migrations/001_notes.sql', 'migrations/002_sessions.sql']) {
      files[path] = await readFile(new URL(path, template), 'utf8');
    }
    files['.github/workflows/deploy.yml'] = await readFile(new URL('deploy.yml', template), 'utf8');
    files['Dockerfile'] = await readFile(new URL('../deploy/business.Dockerfile', import.meta.url), 'utf8');
  }
  const safeName = name.replace(/[&<>"']/g, character => entities[character]);
  return {
    template,
    application: { id, name, backend },
    files: {
      ...studioFiles,
      ...files,
      'src/index.html': html.replaceAll('{{APP_NAME}}', () => safeName),
      'limestreet.yaml': manifest,
      'package.json': json(packageJson),
      'package-lock.json': json(lockfile),
    },
  };
}
