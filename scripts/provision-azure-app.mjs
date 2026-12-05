import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolveCname, resolveTxt } from 'node:dns/promises';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { manifestBackend } from './app-template.mjs';

const platform = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const api = '2025-07-01';
const usage = 'Usage: node scripts/provision-azure-app.mjs <app-id> "<app name>" --repo <owner/name> --domain <parent-domain> [--source <app-directory>] [--yes]';

export function appNames(id, domain) {
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id) || id.endsWith('-')) {
    throw new Error('Azure deployment needs an app ID of up to 32 lowercase letters, numbers and hyphens');
  }
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) throw new Error('Invalid --domain');
  const sql = id.replaceAll('-', '_');
  const hash = createHash('sha256').update(id).digest('hex').slice(0, 10);
  return {
    containerApp: id,
    host: id + '.' + domain,
    database: sql + '_staging',
    login: sql + '_staging_app',
    deployIdentity: 'id-' + id + '-github',
    setupIdentity: 'id-' + id + '-dbsetup',
    setupJob: 'dbsetup-' + hash,
  };
}

export function githubSubject(prefix) {
  if (!/^repo:[^:\s]+$/.test(prefix)) throw new Error('Unexpected GitHub OIDC subject prefix: ' + prefix);
  return prefix + ':ref:refs/heads/main';
}

export function dnsRecords(names, target, verificationId) {
  return [
    { type: 'CNAME', name: names.host, value: target },
    { type: 'TXT', name: 'asuid.' + names.host, value: verificationId },
  ];
}

export function containerAppBody({ location, environmentId, pullIdentity, registry, image, host, issuer, clientId, secrets }) {
  const probe = (type, initialDelaySeconds, periodSeconds, failureThreshold) => ({
    type, tcpSocket: { port: 8080 }, initialDelaySeconds, periodSeconds, failureThreshold, timeoutSeconds: 2,
  });
  return {
    location,
    identity: { type: 'UserAssigned', userAssignedIdentities: { [pullIdentity]: {} } },
    properties: {
      environmentId,
      configuration: {
        activeRevisionsMode: 'Single',
        ingress: { external: true, targetPort: 8080, transport: 'auto', allowInsecure: false },
        registries: [{ server: registry, identity: pullIdentity }],
        secrets: [
          { name: 'database-url', value: secrets.databaseUrl },
          { name: 'oidc-client', value: secrets.clientSecret },
          { name: 'session-key', value: secrets.sessionKey },
        ],
      },
      template: {
        containers: [{
          name: 'app',
          image,
          resources: { cpu: 0.25, memory: '0.5Gi' },
          env: [
            { name: 'NODE_ENV', value: 'production' },
            { name: 'AUTH_MODE', value: 'oidc' },
            { name: 'APP_ORIGIN', value: 'https://' + host },
            { name: 'OIDC_ISSUER', value: issuer },
            { name: 'OIDC_CLIENT_ID', value: clientId },
            { name: 'OIDC_CLIENT_SECRET', secretRef: 'oidc-client' },
            { name: 'OIDC_ROLES_CLAIM', value: 'roles' },
            { name: 'SESSION_SECRET', secretRef: 'session-key' },
            { name: 'DATABASE_URL', secretRef: 'database-url' },
            { name: 'PORT', value: '8080' },
            { name: 'BIND_ADDRESS', value: '0.0.0.0' },
            { name: 'TLS_MODE', value: 'ingress' },
          ],
          probes: [probe('Liveness', 15, 20, 3), probe('Readiness', 5, 10, 6)],
        }],
        scale: { minReplicas: 1, maxReplicas: 1 },
      },
    },
  };
}

// Runs inside the private Container Apps environment with a temporary Entra administrator identity.
const databaseSetup = `
const { Client } = require('pg');
(async () => {
  const e = process.env;
  if (!/^[a-z0-9_]+$/.test(e.LOGIN) || !/^[a-z0-9_]+$/.test(e.DATABASE) || !/^[\\w-]+$/.test(e.LOGIN_PASSWORD)) throw new Error('Invalid names');
  const token = await fetch(e.IDENTITY_ENDPOINT + '?resource=https://ossrdbms-aad.database.windows.net&api-version=2019-08-01&client_id=' + e.CLIENT_ID,
    { headers: { 'X-IDENTITY-HEADER': e.IDENTITY_HEADER } });
  if (!token.ok) throw new Error('Managed identity token request failed: ' + token.status);
  const { access_token } = await token.json();
  const client = new Client({ host: e.PGHOST, user: e.ADMIN_USER, password: access_token, database: 'postgres', ssl: { rejectUnauthorized: true } });
  await client.connect();
  if ((await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [e.LOGIN])).rowCount) throw new Error('Role ' + e.LOGIN + ' already exists. Remove it before retrying.');
  await client.query('CREATE ROLE "' + e.LOGIN + '" LOGIN PASSWORD \\'' + e.LOGIN_PASSWORD + '\\'');
  await client.query('GRANT "' + e.LOGIN + '" TO CURRENT_USER');
  if (!(await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [e.DATABASE])).rowCount) {
    await client.query('CREATE DATABASE "' + e.DATABASE + '" OWNER "' + e.LOGIN + '"');
  } else {
    await client.query('ALTER DATABASE "' + e.DATABASE + '" OWNER TO "' + e.LOGIN + '"');
  }
  await client.query('REVOKE CONNECT, TEMPORARY ON DATABASE "' + e.DATABASE + '" FROM PUBLIC');
  await client.query('REVOKE "' + e.LOGIN + '" FROM CURRENT_USER');
  await client.end();
  console.log('Created ' + e.LOGIN + ' as the owner of ' + e.DATABASE);
})().catch(error => { console.error(error.message); process.exit(1); });
`;

function az(args, { json = true, quiet = false } = {}) {
  const output = execFileSync('az', [...args, '--only-show-errors', ...(json ? ['-o', 'json'] : [])], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'inherit'],
  });
  return json ? (output.trim() ? JSON.parse(output) : null) : output.trim();
}

function tryAz(args) {
  try {
    return az(args, { quiet: true });
  } catch {
    return null;
  }
}

function run(command, args, cwd) {
  console.log('$ ' + [command, ...args].join(' '));
  execFileSync(command, args, { cwd, stdio: 'inherit' });
}

async function armPut(url, body) {
  const directory = await mkdtemp(join(tmpdir(), 'limestreet-arm-'));
  try {
    const file = join(directory, 'body.json');
    await writeFile(file, JSON.stringify(body), { mode: 0o600 });
    return az(['rest', '--method', 'put', '--url', url, '--body', '@' + file]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function waitFor(check, label, attempts = 60, delay = 10_000) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const result = await check();
    if (result) return result;
    await new Promise(done => setTimeout(done, delay));
  }
  throw new Error('Timed out waiting for ' + label);
}

async function dnsReady(records) {
  const [cname, txt] = records;
  const target = await resolveCname(cname.name).catch(() => []);
  const values = (await resolveTxt(txt.name).catch(() => [])).map(parts => parts.join(''));
  return target.some(value => value.toLowerCase() === cname.value.toLowerCase()) && values.includes(txt.value);
}

async function provision(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      repo: { type: 'string' },
      domain: { type: 'string', default: process.env.LIMESTREET_APP_DOMAIN },
      source: { type: 'string' },
      yes: { type: 'boolean', default: false },
    },
  });
  if (positionals.length !== 2 || !values.repo || !values.domain) throw new Error(usage);
  const [id, displayName] = positionals;
  const names = { ...appNames(id, values.domain), entraApp: 'Limestreet ' + displayName.trim() + ' staging' };
  if (!/^[\w.-]+\/[\w.-]+$/.test(values.repo)) throw new Error('--repo must be owner/name');
  const { AZURE_STAGING_RESOURCE_GROUP: group, AZURE_STAGING_APP: platformApp } = process.env;
  if (!group || !platformApp) throw new Error('Set AZURE_STAGING_RESOURCE_GROUP and AZURE_STAGING_APP to the platform staging values');
  const source = resolve(values.source ?? join(platform, '..', id));
  const manifest = parse(await readFile(join(source, 'limestreet.yaml'), 'utf8'));
  if (manifest?.metadata?.id !== id || manifestBackend(manifest) !== true) {
    throw new Error('Expected the app with a backend ' + id + ' at ' + source + '. Run scripts/setup-app.mjs first or pass --source.');
  }

  const account = az(['account', 'show']);
  const subscription = account.id;
  const tenant = account.tenantId;
  const base = `https://management.azure.com/subscriptions/${subscription}/resourceGroups/${group}/providers`;
  const platformDefinition = az(['containerapp', 'show', '-g', group, '-n', platformApp]);
  const environmentId = platformDefinition.properties.environmentId;
  const environmentName = environmentId.split('/').at(-1);
  const pullIdentity = platformDefinition.properties.configuration.registries[0].identity;
  const registry = platformDefinition.properties.configuration.registries[0].server;
  const registryName = registry.split('.')[0];
  const toolImage = platformDefinition.properties.template.containers[0].image;
  const location = platformDefinition.location;
  const environment = az(['containerapp', 'env', 'show', '--ids', environmentId]);
  const servers = az(['postgres', 'flexible-server', 'list', '-g', group]);
  if (servers.length !== 1) throw new Error('Expected one PostgreSQL server in ' + group);
  const server = servers[0];
  const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`;
  const appUrl = `${base}/Microsoft.App/containerApps/${names.containerApp}?api-version=${api}`;
  const existingApp = tryAz(['containerapp', 'show', '-g', group, '-n', names.containerApp]);
  const subjectPrefix = execFileSync('gh', ['api', `repos/${values.repo}/actions/oidc/customization/sub`, '--jq', '.sub_claim_prefix // empty'], { encoding: 'utf8' }).trim();
  const subject = githubSubject(subjectPrefix || 'repo:' + values.repo);

  console.log(`Plan for ${displayName} (${id}) in ${group}:
  - Entra app registration "${names.entraApp}" with business_reader and business_editor roles, callback https://${names.host}/api/auth/callback
  - ${existingApp ? 'Keep' : 'Create'} PostgreSQL login ${names.login} owning database ${names.database} on ${server.name}${existingApp ? '' : ' (temporary Entra admin job ' + names.setupJob + ')'}
  - ${existingApp ? 'Keep' : 'Create'} Container App ${names.containerApp} in ${environmentName}, first image built from ${source}
  - GitHub deploy identity ${names.deployIdentity} for ${subject} with AcrPush on ${registryName} and Container Apps Contributor on ${names.containerApp}
  - Repository variables on ${values.repo}
  - Custom domain https://${names.host} with a managed certificate once DNS is in place`);
  if (!values.yes) {
    console.log('\nRerun with --yes to apply.');
    return;
  }

  let entra = az(['ad', 'app', 'list', '--display-name', names.entraApp, '--query', '[0].{appId:appId,id:id}']);
  if (!entra) {
    const roles = ['reader', 'editor'].map(role => ({
      id: randomUUID(), allowedMemberTypes: ['User'], isEnabled: true, value: 'business_' + role,
      displayName: displayName + ' ' + role, description: (role === 'reader' ? 'View ' : 'View and change ') + displayName + ' data',
    }));
    entra = az(['ad', 'app', 'create', '--display-name', names.entraApp, '--sign-in-audience', 'AzureADMyOrg',
      '--web-redirect-uris', `https://${names.host}/api/auth/callback`, '--app-roles', JSON.stringify(roles),
      '--query', '{appId:appId,id:id}']);
    console.log('Created Entra app ' + entra.appId);
  }
  const servicePrincipal = tryAz(['ad', 'sp', 'show', '--id', entra.appId]) ?? az(['ad', 'sp', 'create', '--id', entra.appId]);
  const me = tryAz(['ad', 'signed-in-user', 'show', '--query', '{id:id}']);
  if (me) {
    const appRoles = az(['ad', 'app', 'show', '--id', entra.appId, '--query', 'appRoles']);
    for (const role of appRoles) {
      tryAz(['rest', '--method', 'post', '--url', `https://graph.microsoft.com/v1.0/servicePrincipals/${servicePrincipal.id}/appRoleAssignedTo`,
        '--body', JSON.stringify({ principalId: me.id, resourceId: servicePrincipal.id, appRoleId: role.id })]);
    }
  }

  if (!existingApp) {
    const password = randomBytes(24).toString('base64url');
    const setupIdentity = az(['identity', 'create', '-g', group, '-n', names.setupIdentity, '-l', location]);
    const jobUrl = `${base}/Microsoft.App/jobs/${names.setupJob}?api-version=${api}`;
    try {
      az(['postgres', 'flexible-server', 'microsoft-entra-admin', 'create', '-g', group, '-s', server.name,
        '--display-name', names.setupIdentity, '--object-id', setupIdentity.principalId, '--type', 'ServicePrincipal']);
      await armPut(jobUrl, {
        location,
        identity: { type: 'UserAssigned', userAssignedIdentities: { [setupIdentity.id]: {}, [pullIdentity]: {} } },
        properties: {
          environmentId,
          configuration: {
            triggerType: 'Manual', replicaTimeout: 300, replicaRetryLimit: 0,
            manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 },
            registries: [{ server: registry, identity: pullIdentity }],
            secrets: [{ name: 'login-password', value: password }],
          },
          template: {
            containers: [{
              name: 'dbsetup', image: toolImage, command: ['node', '-e', databaseSetup],
              resources: { cpu: 0.25, memory: '0.5Gi' },
              env: [
                { name: 'PGHOST', value: server.fullyQualifiedDomainName },
                { name: 'ADMIN_USER', value: names.setupIdentity },
                { name: 'CLIENT_ID', value: setupIdentity.clientId },
                { name: 'DATABASE', value: names.database },
                { name: 'LOGIN', value: names.login },
                { name: 'LOGIN_PASSWORD', secretRef: 'login-password' },
              ],
            }],
          },
        },
      });
      const execution = az(['rest', '--method', 'post', '--url', `${base}/Microsoft.App/jobs/${names.setupJob}/start?api-version=${api}`]);
      const status = await waitFor(() => {
        const current = az(['rest', '--method', 'get', '--url', `${base}/Microsoft.App/jobs/${names.setupJob}/executions/${execution.name}?api-version=${api}`]);
        return ['Succeeded', 'Failed', 'Stopped', 'Degraded'].includes(current.properties.status) && current.properties.status;
      }, 'the database setup job', 40, 10_000);
      if (status !== 'Succeeded') throw new Error('The database setup job ' + status.toLowerCase() + '. Check its logs in the Azure portal.');
    } finally {
      tryAz(['postgres', 'flexible-server', 'microsoft-entra-admin', 'delete', '-g', group, '-s', server.name, '-i', setupIdentity.principalId, '--yes']);
      tryAz(['rest', '--method', 'delete', '--url', jobUrl]);
      tryAz(['identity', 'delete', '-g', group, '-n', names.setupIdentity]);
      console.log('Removed the temporary database administrator, job and identity');
    }

    const image = `${registry}/${names.containerApp}:initial-${Date.now()}`;
    const context = await mkdtemp(join(tmpdir(), 'limestreet-image-'));
    try {
      run('npm', ['run', 'package', '--', join(context, 'release')], source);
      run('az', ['acr', 'login', '-n', registryName], source);
      run('docker', ['build', '--platform', 'linux/amd64', '-f', join(source, 'Dockerfile'), '-t', image, context], source);
      run('docker', ['push', image], source);
    } finally {
      await rm(context, { recursive: true, force: true });
    }
    const clientSecret = az(['ad', 'app', 'credential', 'reset', '--id', entra.appId, '--append', '--display-name', 'staging-runtime', '--years', '1', '--query', 'password']);
    await armPut(appUrl, containerAppBody({
      location, environmentId, pullIdentity, registry, image, host: names.host, issuer, clientId: entra.appId,
      secrets: {
        databaseUrl: `postgresql://${names.login}:${password}@${server.fullyQualifiedDomainName}:5432/${names.database}?sslmode=verify-full`,
        clientSecret,
        sessionKey: randomBytes(48).toString('base64url'),
      },
    }));
    console.log('Created Container App ' + names.containerApp);
  }
  const app = az(['containerapp', 'show', '-g', group, '-n', names.containerApp]);

  const deployer = tryAz(['identity', 'show', '-g', group, '-n', names.deployIdentity])
    ?? az(['identity', 'create', '-g', group, '-n', names.deployIdentity, '-l', location]);
  const credentials = az(['identity', 'federated-credential', 'list', '-g', group, '--identity-name', names.deployIdentity]);
  if (!credentials.some(credential => credential.subject === subject)) {
    az(['identity', 'federated-credential', 'create', '-g', group, '--identity-name', names.deployIdentity, '-n', 'github-main',
      '--issuer', 'https://token.actions.githubusercontent.com', '--subject', subject, '--audiences', 'api://AzureADTokenExchange']);
  }
  const registryId = az(['acr', 'show', '-n', registryName, '--query', 'id']);
  for (const [role, scope] of [['AcrPush', registryId], ['Container Apps Contributor', app.id]]) {
    az(['role', 'assignment', 'create', '--assignee-object-id', deployer.principalId, '--assignee-principal-type', 'ServicePrincipal', '--role', role, '--scope', scope]);
  }
  for (const [name, value] of Object.entries({
    AZURE_CLIENT_ID: deployer.clientId, AZURE_TENANT_ID: tenant, AZURE_SUBSCRIPTION_ID: subscription,
    AZURE_RESOURCE_GROUP: group, AZURE_REGISTRY: registryName, AZURE_CONTAINER_APP: names.containerApp,
    APP_ORIGIN: 'https://' + names.host,
  })) {
    execFileSync('gh', ['variable', 'set', name, '-R', values.repo, '-b', value], { stdio: 'inherit' });
  }
  console.log('Configured GitHub variables on ' + values.repo);

  const records = dnsRecords(names, app.properties.configuration.ingress.fqdn, environment.properties.customDomainConfiguration.customDomainVerificationId);
  const bound = (app.properties.configuration.ingress.customDomains ?? []).some(domain => domain.name === names.host && domain.bindingType === 'SniEnabled');
  if (bound) {
    console.log(`\n${displayName} is live at https://${names.host}/`);
  } else if (await dnsReady(records)) {
    if (!(app.properties.configuration.ingress.customDomains ?? []).some(domain => domain.name === names.host)) {
      az(['containerapp', 'hostname', 'add', '-g', group, '-n', names.containerApp, '--hostname', names.host]);
    }
    az(['containerapp', 'hostname', 'bind', '-g', group, '-n', names.containerApp, '--hostname', names.host,
      '--environment', environmentName, '--validation-method', 'CNAME']);
    console.log(`\n${displayName} is live at https://${names.host}/`);
  } else {
    console.log('\nAdd these DNS records at your DNS provider, then rerun this command to bind the domain:');
    for (const record of records) console.log(`  ${record.type.padEnd(5)} ${record.name}  ->  ${record.value}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await provision(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
