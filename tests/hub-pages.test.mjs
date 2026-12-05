import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { matchPage, pages, reservedPaths } from '../apps/hub/src/pages/registry.ts';

const pagesDirectory = fileURLToPath(new URL('../apps/hub/src/pages/', import.meta.url));

test('Hub pages use unique top-level paths that avoid reserved URLs', () => {
  const paths = pages.map(page => page.path);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) {
    assert.match(path, /^[a-z][a-z0-9-]*$/, path);
    assert.ok(!reservedPaths.includes(path), path + ' is reserved');
  }
});

test('Hub URLs resolve to their page only when a subpage pattern matches', () => {
  assert.equal(matchPage('/catalogue')?.path, 'catalogue');
  assert.equal(matchPage('/catalogue/programme-portal/setup/')?.path, 'catalogue');
  assert.equal(matchPage('/articles/offerings')?.path, 'articles');
  assert.equal(matchPage('/studio/articles/month-end-close-ai-explainer')?.path, 'studio');
  assert.equal(matchPage('/studio/articles')?.path, 'studio');
  assert.equal(matchPage('/catalogue/programme-portal'), undefined);
  assert.equal(matchPage('/drive/extra'), undefined);
  assert.equal(matchPage('/unknown'), undefined);
});

test('the article builder requires sign-in and catalogue registration', () => {
  const studio = pages.find(page => page.path === 'studio');
  assert.equal(studio?.public, undefined);
  assert.equal(studio?.permission, 'catalogue:register');
});

test('Hub pages do not import other pages', async () => {
  const entries = await readdir(pagesDirectory, { recursive: true, withFileTypes: true });
  const files = entries.filter(entry => entry.isFile() && entry.name.endsWith('.ts'))
    .map(entry => join(entry.parentPath, entry.name))
    .filter(file => relative(pagesDirectory, file).includes(sep));
  assert.ok(files.length, 'expected at least one page module');
  for (const file of files) {
    const owner = relative(pagesDirectory, file).split(sep)[0];
    const source = await readFile(file, 'utf8');
    for (const [, specifier] of source.matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) {
      const target = relative(pagesDirectory, resolve(dirname(file), specifier));
      if (target.startsWith('..')) continue;
      assert.equal(target.split(sep)[0], owner, relative(pagesDirectory, file) + ' imports ' + specifier);
    }
  }
});
