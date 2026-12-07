import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { INestApplication } from '@nestjs/common';

// Serves the built Angular app at the origin root while leaving API routes to Nest.
export function serveWebApp(app: INestApplication, distribution = process.env.FINANCE_APP_DIST) {
  if (!distribution) return;
  const root = resolve(distribution);
  if (!existsSync(resolve(root, 'index.html'))) throw new Error('FINANCE_APP_DIST must point to a built app containing index.html.');
  const isApiRequest = (path: string) => path === '/api' || path.startsWith('/api/');
  const staticFiles = express.static(root, { index: 'index.html', redirect: false });

  app.use(function webSecurityHeaders(request: Request, response: Response, next: NextFunction) {
    if (isApiRequest(request.path)) return next();
    response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; frame-ancestors 'none'");
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(function webAppStatic(request: Request, response: Response, next: NextFunction) {
    if (isApiRequest(request.path)) return next();
    staticFiles(request, response, next);
  });
  app.use(function webSpaFallback(request: Request, response: Response, next: NextFunction) {
    if (request.method !== 'GET' || isApiRequest(request.path)) return next();
    response.sendFile(resolve(root, 'index.html'));
  });
}
