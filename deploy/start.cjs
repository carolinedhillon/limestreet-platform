const { createServer, request: proxyRequest } = require('node:http');
const { basename, dirname, resolve } = require('node:path');
const compression = require('compression');
const { createApp } = require('../apps/control-api/dist/main.js');
const { createPool } = require('../apps/control-api/dist/database.js');
const { migrate } = require('../apps/control-api/dist/migrate.js');
const { readHubOrigins } = require('../apps/control-api/dist/hub-origins.js');

function configureHubStatic(app, hubDirectory) {
  const bundle = /^\/[a-zA-Z0-9_-]+-[a-zA-Z0-9_-]{8}\.(?:js|css)$/;
  app.use(compression({
    filter: (request, response) => bundle.test(request.path) && compression.filter(request, response),
  }));
  app.useStaticAssets(hubDirectory, {
    setHeaders(response, path) {
      if (dirname(path) === hubDirectory && bundle.test('/' + basename(path))) {
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  });
  app.getHttpAdapter().get(/^\/(?!api(?:\/|$))[a-z0-9-]+(?:\/[a-z0-9-]+){0,2}\/?$/, (_request, response) => {
    response.sendFile(resolve(hubDirectory, 'index.html'));
  });
}

async function start() {
  const origins = readHubOrigins();
  if (origins[0].protocol !== 'https:' || process.env.AUTH_MODE !== 'oidc') {
    throw new Error('Shared deployment requires an HTTPS Hub origin and OIDC');
  }

  const pool = createPool();
  try {
    await migrate(pool);
  } finally {
    await pool.end();
  }

  const app = await createApp();
  const hubDirectory = resolve(__dirname, '../apps/hub/dist/browser');
  configureHubStatic(app, hubDirectory);
  await app.listen(0, '127.0.0.1');
  const upstream = new URL(await app.getUrl());
  const server = createServer((incoming, outgoing) => {
    const headers = Object.fromEntries(Object.entries(incoming.headers).filter(([name]) =>
      name !== 'forwarded' && !name.startsWith('x-forwarded-'),
    ));
    // The platform ingress terminates TLS and must reject or redirect plain HTTP.
    const forwardedHost = String(incoming.headers['x-forwarded-host'] ?? '').split(',', 1)[0].trim().toLowerCase();
    const origin = origins.find(candidate => candidate.host === forwardedHost) ??
      origins.find(candidate => candidate.host === String(incoming.headers.host ?? '').toLowerCase()) ?? origins[0];
    headers.host = origin.host;
    headers['x-forwarded-host'] = origin.host;
    headers['x-forwarded-proto'] = 'https';
    const request = proxyRequest(new URL(upstream), {
      method: incoming.method, path: incoming.url, headers,
    }, response => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
    });
    request.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    outgoing.on('close', () => {
      if (!outgoing.writableEnded) request.destroy();
    });
    incoming.pipe(request);
  });

  try {
    await new Promise((resolve, reject) =>
      server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0', resolve).once('error', reject),
    );
  } catch (error) {
    await app.close();
    throw error;
  }

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      server.close(async () => {
        await app.close();
      });
    });
  }
}

if (require.main === module) {
  void start().catch(error => {
    console.error('Could not start Limestreet:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { configureHubStatic };
