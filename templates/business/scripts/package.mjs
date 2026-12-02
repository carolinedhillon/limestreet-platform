import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

if (process.argv.length > 3) throw new Error('Usage: npm run package -- [new-release-directory]');

const source = new URL('../', import.meta.url);
const output = resolve(process.argv[2] ?? 'dist/release');
const manifest = JSON.parse(await readFile(new URL('package.json', source), 'utf8'));
const migrations = await readdir(new URL('migrations/', source));
const files = [
  'package-lock.json', 'README.md',
  'dist/index.html', 'dist/app.js', 'dist/styles.css',
  'scripts/server.mjs', 'scripts/identity.mjs', 'scripts/database.mjs', 'scripts/migrate.mjs',
  ...migrations.filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).map(name => 'migrations/' + name),
];

await mkdir(output);
try {
  for (const directory of ['dist', 'migrations', 'scripts']) await mkdir(join(output, directory));
  for (const file of files) await copyFile(new URL(file, source), join(output, file));
  const { start, 'db:migrate': migrate } = manifest.scripts;
  await writeFile(join(output, 'package.json'), JSON.stringify({ ...manifest, scripts: { start, 'db:migrate': migrate } }, null, 2) + '\n');
} catch (error) {
  await rm(output, { recursive: true, force: true });
  throw error;
}
console.log('Packaged the Business runtime in ' + output);
