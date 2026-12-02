import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse } from 'yaml';

const output = resolve(process.argv[2] ?? 'dist/discussion-studio');
const example = new URL('../examples/discussion-studio/', import.meta.url);
const schemaUrl = new URL('../packages/application-manifest/schema.json', import.meta.url);
const [schemaText, manifestText, html] = await Promise.all([
  readFile(schemaUrl, 'utf8'),
  readFile(new URL('limestreet.yaml', example), 'utf8'),
  readFile(new URL('index.html', example)),
]);
const manifest = parse(manifestText);
const validate = new Ajv2020({ allErrors: true }).compile(JSON.parse(schemaText));
if (!validate(manifest)) {
  throw new Error('Invalid Discussion Studio manifest: ' + JSON.stringify(validate.errors));
}
if (manifest.spec.profile !== 'experience' || !manifest.spec.presentation.includes('standalone') ||
    manifest.spec.requestedCapabilities?.length) {
  throw new Error('The reference release requires a standalone experience with no requested capabilities');
}
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: new URL('../', import.meta.url), encoding: 'utf8',
}).trim();
const release = {
  schemaVersion: 1,
  applicationId: manifest.metadata.id,
  sourceCommit,
  files: { 'index.html': { sha256: createHash('sha256').update(html).digest('hex') } },
};

await mkdir(resolve(output, '..'), { recursive: true });
await mkdir(output);
await mkdir(join(output, 'site'));
await writeFile(join(output, 'site', 'index.html'), html);
await writeFile(join(output, 'release.json'), JSON.stringify(release, null, 2) + '\n');
console.log('Reference release written to ' + output);
