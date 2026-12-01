import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse, stringify } from 'yaml';

const template = new URL('../templates/static-experience/', import.meta.url);
const schemaUrl = new URL('../packages/application-manifest/schema.json', import.meta.url);
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

async function provision(args) {
  if (args.length < 2 || args.length > 3) {
    throw new Error('Usage: node scripts/provision-app.mjs <app-id> "<app name>" [parent-directory]');
  }
  const [id, displayName, parent = 'dist/provisioned'] = args;
  const name = displayName.trim();
  if (!name || /[\u0000-\u001f\u007f]/u.test(name)) {
    throw new Error('Application name must be a single line of text');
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
  const packageJson = { ...packageMetadata, private: true, scripts: { build: 'node scripts/build.mjs' } };
  const lockfile = {
    name: packageMetadata.name,
    version: packageMetadata.version,
    lockfileVersion: 3,
    requires: true,
    packages: { '': packageMetadata },
  };

  const html = await readFile(new URL('src/index.html', template), 'utf8');
  const safeName = name.replace(/[&<>"']/g, character => entities[character]);
  const parentDirectory = resolve(parent);
  const destination = join(parentDirectory, id);
  await mkdir(parentDirectory, { recursive: true });
  try {
    await mkdir(destination);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Choose a new repository directory: ' + destination);
    throw error;
  }

  try {
    await mkdir(join(destination, 'src'));
    await cp(new URL('scripts/', template), join(destination, 'scripts'), { recursive: true });
    await cp(new URL('README.md', template), join(destination, 'README.md'));
    await cp(new URL('gitignore', template), join(destination, '.gitignore'));
    await writeFile(join(destination, 'src/index.html'), html.replaceAll('{{APP_NAME}}', () => safeName));
    await writeFile(join(destination, 'limestreet.yaml'), manifest);
    await writeFile(join(destination, 'package.json'), JSON.stringify(packageJson, null, 2) + '\n');
    await writeFile(join(destination, 'package-lock.json'), JSON.stringify(lockfile, null, 2) + '\n');
    execFileSync('git', ['init', '--template=', '--initial-branch=main', '--quiet'], { cwd: destination });
  } catch (error) {
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
  console.log('Created local repository at ' + destination);
}

try {
  await provision(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
