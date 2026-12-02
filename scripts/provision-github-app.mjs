import { readFile } from 'node:fs/promises';
import { provisionGithubApp } from './github-provisioning.mjs';

try {
  const args = process.argv.slice(2);
  if (args.length !== 2) throw new Error('Usage: node scripts/provision-github-app.mjs <app-id> "<app name>"');
  const [id, name] = args;
  const env = process.env;
  if (!env.LIMESTREET_GITHUB_PRIVATE_KEY_FILE) throw new Error('Set LIMESTREET_GITHUB_PRIVATE_KEY_FILE');
  const record = await provisionGithubApp({
    id, name,
    owner: env.LIMESTREET_GITHUB_OWNER,
    templateOwner: env.LIMESTREET_GITHUB_TEMPLATE_OWNER,
    templateRepository: env.LIMESTREET_GITHUB_TEMPLATE_REPO,
    stateDirectory: env.LIMESTREET_GITHUB_PROVISION_STATE ?? '.limestreet/provisioning',
    catalogueOrigin: env.LIMESTREET_CATALOGUE_ORIGIN ?? 'http://127.0.0.1:3000',
    clientId: env.LIMESTREET_GITHUB_CLIENT_ID,
    installationId: env.LIMESTREET_GITHUB_INSTALLATION_ID,
    privateKey: await readFile(env.LIMESTREET_GITHUB_PRIVATE_KEY_FILE),
  });
  console.log('Registered ' + record.id + ' at ' + record.repositoryUrl);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
