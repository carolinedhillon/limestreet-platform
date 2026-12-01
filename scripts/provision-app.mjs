import { execFileSync } from 'node:child_process';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { renderAppTemplate } from './app-template.mjs';

async function provision(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: { profile: { type: 'string', default: 'experience' } },
  });
  if (positionals.length < 2 || positionals.length > 3) {
    throw new Error('Usage: node scripts/provision-app.mjs [--profile experience|business] <app-id> "<app name>" [parent-directory]');
  }
  const [id, displayName, parent = 'dist/provisioned'] = positionals;
  const { files, template } = await renderAppTemplate(id, displayName, values.profile);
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
    await cp(new URL('scripts/', template), join(destination, 'scripts'), { recursive: true });
    await cp(new URL('README.md', template), join(destination, 'README.md'));
    await cp(new URL('gitignore', template), join(destination, '.gitignore'));
    for (const [path, content] of Object.entries(files)) {
      const target = join(destination, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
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
