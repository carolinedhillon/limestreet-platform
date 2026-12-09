import assert from 'node:assert/strict';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import deployment from '../deploy/start.cjs';

test('deployment compresses and caches only fingerprinted Hub bundles', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'limestreet-static-test-'));
  const bundle = 'const message = "Limestreet";\n'.repeat(250);
  const files = ['index.html', 'main-ABCD1234.js', 'chunk-BbYe7G-b.js', 'main.js'];
  await Promise.all(files.map(file => writeFile(join(directory, file), file === 'index.html' ? '<html>Hub</html>' : bundle)));
  t.after(async () => {
    await Promise.all(files.map(file => unlink(join(directory, file))));
    await rmdir(directory);
  });

  class TestModule {}
  Module({})(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  t.after(() => app.close());
  app.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  deployment.configureHubStatic(app, directory);
  app.getHttpAdapter().get('/api/private/main-ABCD1234.js', (_request, response) => response.type('js').send(bundle));
  app.getHttpAdapter().get('/api/v1/auth/session', (_request, response) => response.json({ signedIn: false }));
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  const request = (path, acceptEncoding = 'gzip') => new Promise((resolve, reject) => {
    get(origin + path, { headers: { 'accept-encoding': acceptEncoding } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });

  const compressed = await request('/main-ABCD1234.js');
  assert.equal(compressed.status, 200);
  assert.equal(compressed.headers['content-encoding'], 'gzip');
  assert.match(compressed.headers.vary, /accept-encoding/i);
  assert.equal(compressed.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(gunzipSync(compressed.body).toString(), bundle);
  assert.ok(compressed.body.length < Buffer.byteLength(bundle));

  const lazyChunk = await request('/chunk-BbYe7G-b.js');
  assert.equal(lazyChunk.headers['content-encoding'], 'gzip');
  assert.equal(lazyChunk.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(gunzipSync(lazyChunk.body).toString(), bundle);

  const identity = await request('/main-ABCD1234.js', 'identity');
  assert.equal(identity.headers['content-encoding'], undefined);
  assert.equal(identity.body.toString(), bundle);

  for (const path of ['/main.js', '/landing', '/api/private/main-ABCD1234.js', '/api/v1/auth/session']) {
    const response = await request(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['content-encoding'], undefined);
  }
});
