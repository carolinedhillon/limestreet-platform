import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { access, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';

const platform = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const usage = 'Usage: node scripts/setup-app.mjs [--profile experience|business] [--dir <parent-directory>] <app-id> "<app name>"';

// Spread apps across ports so several generated apps can run side by side.
export function localPorts(id) {
  const offset = createHash('sha256').update(id).digest().readUInt16BE(0) % 500;
  return { app: 4400 + offset, database: 55500 + offset };
}

export function businessEnv(example, id) {
  const ports = localPorts(id);
  const password = randomBytes(18).toString('base64url');
  const values = {
    POSTGRES_PASSWORD: password,
    DATABASE_URL: `postgresql://business_app:${password}@127.0.0.1:${ports.database}/business_app`,
    POSTGRES_PORT: String(ports.database),
    PORT: String(ports.app),
  };
  return example.replace(/^([A-Z_]+)=.*$/gm, (line, key) => key in values ? key + '=' + values[key] : line);
}

async function exists(path) {
  return access(path).then(() => true, () => false);
}

function run(command, args, cwd) {
  console.log('\n$ ' + [command, ...args].join(' '));
  execFileSync(command, args, { cwd, stdio: 'inherit' });
}

async function setup(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { profile: { type: 'string', default: 'experience' }, dir: { type: 'string', default: resolve(platform, '..') } },
  });
  if (positionals.length !== 2) throw new Error(usage);
  const [id, name] = positionals;
  const { profile } = values;
  if (profile !== 'experience' && profile !== 'business') {
    throw new Error('Local setup supports the experience and business profiles');
  }
  const repository = join(resolve(values.dir), id);

  if (await exists(repository)) {
    const manifest = await readFile(join(repository, 'limestreet.yaml'), 'utf8').then(parse, () => null);
    if (manifest?.metadata?.id !== id || manifest?.spec?.profile !== profile) {
      throw new Error('The directory exists but is not the ' + profile + ' app ' + id + ': ' + repository);
    }
    console.log('Using the existing repository at ' + repository);
  } else {
    run(process.execPath, ['scripts/provision-app.mjs', '--profile', profile, id, name, resolve(values.dir)], platform);
  }

  if (profile === 'experience') {
    run('npm', ['ci', '--offline', '--no-audit', '--ignore-scripts'], repository);
    run('npm', ['run', 'build'], repository);
    const port = localPorts(id).app;
    console.log(`\n${name} is ready in ${repository}\nServe it with: python3 -m http.server ${port} --bind 127.0.0.1 --directory dist`);
    console.log(`Then open http://127.0.0.1:${port}/`);
    return;
  }

  const env = join(repository, '.env');
  if (await exists(env)) {
    console.log('Keeping the existing .env');
  } else {
    await writeFile(env, businessEnv(await readFile(join(repository, '.env.example'), 'utf8'), id), { mode: 0o600 });
    console.log('Created .env with a generated local database password');
  }
  run('docker', ['compose', 'up', '-d', '--wait', 'postgres'], repository);
  run('npm', ['ci', '--no-audit', '--ignore-scripts'], repository);
  run('npm', ['run', 'db:migrate'], repository);
  run('npm', ['run', 'build'], repository);
  const port = (await readFile(env, 'utf8')).match(/^PORT=(\d+)$/m)?.[1] ?? '4302';
  console.log(`\n${name} is ready in ${repository}\nStart it with: cd ${JSON.stringify(repository)} && npm start`);
  console.log(`Then open http://127.0.0.1:${port}/`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await setup(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
