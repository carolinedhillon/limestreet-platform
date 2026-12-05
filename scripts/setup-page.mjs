import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const platform = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pagesDir = join(platform, 'apps/hub/src/pages');
const registryFile = join(pagesDir, 'registry.ts');
const usage = 'Usage: node scripts/setup-page.mjs <page-id> "<page name>"';
// Mirrors the Control API ID rule and the Hub's reserved URL segments.
const idPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const reserved = ['api', 'apps', 'assets'];

function quote(value) {
  return "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'";
}

function escapeHtml(value) {
  return value.replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
}

function className(id) {
  return id.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join('') + 'Page';
}

async function exists(path) {
  return access(path).then(() => true, () => false);
}

async function writeIfMissing(path, content) {
  if (await exists(path)) return console.log('Kept ' + path);
  await writeFile(path, content);
  console.log('Created ' + path);
}

async function addRegistryEntry(id, name) {
  const registry = await readFile(registryFile, 'utf8');
  if (registry.includes('path: ' + quote(id) + ',')) return console.log('Registry already lists /' + id);
  const start = registry.indexOf('export const pages');
  const end = start === -1 ? -1 : registry.indexOf('\n];', start);
  if (end === -1) throw new Error('Could not find the pages array in ' + registryFile);
  const entry = [
    '  {',
    '    path: ' + quote(id) + ', label: ' + quote(name) + ", icon: 'article', keywords: " + quote(id + ' page') + ", group: 'Pages',",
    '    load: () => import(' + quote('./' + id + '/' + id) + ').then(module => module.' + className(id) + '),',
    '  },',
  ].join('\n');
  await writeFile(registryFile, registry.slice(0, end + 1) + entry + '\n' + registry.slice(end + 1));
  console.log('Added /' + id + ' to ' + registryFile);
}

async function main() {
  const { positionals } = parseArgs({ allowPositionals: true, strict: true });
  const [id, name] = positionals;
  if (positionals.length !== 2 || !name?.trim()) {
    console.error(usage);
    process.exit(1);
  }
  if (!idPattern.test(id) || reserved.includes(id)) {
    throw new Error('Invalid page ID "' + id + '": use lowercase letters, numbers and hyphens, and avoid ' + reserved.join(', '));
  }
  const label = name.trim();
  const dir = join(pagesDir, id);
  await mkdir(dir, { recursive: true });
  await writeIfMissing(join(dir, id + '.ts'), [
    "import { Component } from '@angular/core';",
    "import { PageHeading } from '../../page-heading';",
    '',
    '@Component({',
    "  selector: 'ls-" + id + "-page',",
    "  host: { class: 'hub-page' },",
    '  imports: [PageHeading],',
    "  templateUrl: './" + id + ".html',",
    '})',
    'export class ' + className(id) + ' {}',
    '',
  ].join('\n'));
  await writeIfMissing(join(dir, id + '.html'), [
    '<ls-page-heading heading="' + escapeHtml(label) + '" description="Placeholder page. Replace this content with the page." />',
    '<section aria-label="' + escapeHtml(label) + '">',
    '  <p class="empty">This page is a placeholder.</p>',
    '</section>',
    '',
  ].join('\n'));
  await addRegistryEntry(id, label);
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
