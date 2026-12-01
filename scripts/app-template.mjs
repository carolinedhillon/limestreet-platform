import { readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse, stringify } from 'yaml';

export const staticTemplate = new URL('../templates/static-experience/', import.meta.url);
export const studioPaths = Object.freeze([
  'studio.code-workspace', '.vscode/tasks.json', 'AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md',
]);
const schemaUrl = new URL('../packages/application-manifest/schema.json', import.meta.url);
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const json = value => JSON.stringify(value, null, 2) + '\n';

export async function renderAppTemplate(id, displayName) {
  const name = displayName.trim();
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/u.test(name)) {
    throw new Error('Application name must be a single line of text up to 120 characters');
  }

  const manifest = stringify({
    apiVersion: 'limestreet.io/v1alpha1',
    kind: 'Application',
    metadata: { id, name },
    spec: { profile: 'experience', presentation: ['standalone'], requestedCapabilities: [] },
  });
  const schema = JSON.parse(await readFile(schemaUrl, 'utf8'));
  const ajv = new Ajv2020({ allErrors: true });
  if (!ajv.validate(schema, parse(manifest))) throw new Error('Invalid application manifest: ' + ajv.errorsText());

  const packageMetadata = {
    name: 'limestreet-app-' + id,
    version: '0.1.0',
    engines: { node: '>=22.12 <23' },
  };
  const html = await readFile(new URL('src/index.html', staticTemplate), 'utf8');
  const studioFiles = Object.fromEntries(await Promise.all(studioPaths.map(async path =>
    [path, await readFile(new URL(path, staticTemplate), 'utf8')],
  )));
  const safeName = name.replace(/[&<>"']/g, character => entities[character]);
  return {
    application: { id, name, profile: 'experience' },
    files: {
      ...studioFiles,
      'src/index.html': html.replaceAll('{{APP_NAME}}', () => safeName),
      'limestreet.yaml': manifest,
      'package.json': json({ ...packageMetadata, private: true, scripts: { build: 'node scripts/build.mjs' } }),
      'package-lock.json': json({
        name: packageMetadata.name, version: packageMetadata.version, lockfileVersion: 3,
        requires: true, packages: { '': packageMetadata },
      }),
    },
  };
}
