import { test, expect } from '@playwright/test';
import { Module } from '@nestjs/common';
import { NestFactory, APP_GUARD } from '@nestjs/core';
import express from 'express';
import { resolve } from 'node:path';
await import('openid-client');
const auth = (await import('../../apps/control-api/dist/auth.js')).default;
const proposals = (await import('../../apps/control-api/dist/proposals.js')).default;
const reports = (await import('../../apps/control-api/dist/test-reports.js')).default;

import { directory, inherited } from './directory.mjs';
const { AccessManagement } = (await import('../../apps/control-api/dist/access-management.js')).default;
const { ProposalAccessController } = (await import('../../apps/control-api/dist/proposal-access.js')).default;
process.env.PROPOSALS_CLIENT_ID = 'e72f1ead-8eba-4a09-a6c1-3d32834c137c';
const { manager, state } = directory(AccessManagement);
const { Identity, AccessGuard } = auth;
const { ProposalsController, ProposalSource } = proposals;
const source = new ProposalSource();
const fdp = source.entries.find(entry => entry.client === 'standard-life' && entry.slug === 'fdp');
source.entries = [
  fdp,
  { ...fdp, slug: 'ai', title: 'AI review', roles: ['Proposals.Admin', 'StandardLife.Reader'] },
  { ...fdp, client: 'aviva', name: 'Aviva', title: 'Aviva finance', roles: ['Proposals.Admin', 'Aviva.Reader'] },
];
let reads, member, app, origin;
source.read = async entry => {
  reads++;
  return { content: { summary: 'Synthetic review for ' + entry.name, sections: entry.preview.sections }, version: '"sample-version"' };
};
let publishes = [];
source.publish = async (item, content, version, actor) => publishes.push({ item, content, version, actor });
const reader = ['StandardLife.FDP.Reader'];
const path = '/proposals/standard-life/fdp';
const identity = {
  mode: 'oidc',
  actor: () => ({ subject: 'admin', name: 'Sample admin' }),
  hubOrigin: () => origin,
  checkOrigin: req => { if (req.get('origin') !== origin) throw new Error('Bad origin'); },
  status: req => ({ signedIn: !!req.session.member, permissions: req.session.member?.permissions ?? [] }),
};

test.beforeAll(async () => {
  class Harness {}
  Module({
    controllers: [ProposalAccessController, ProposalsController, reports.TestReportsController],
    providers: [{ provide: AccessManagement, useValue: manager }, { provide: Identity, useValue: identity }, { provide: ProposalSource, useValue: source },
      { provide: APP_GUARD, useClass: AccessGuard }],
  })(Harness);
  app = await NestFactory.create(Harness, { logger: false, abortOnError: false });
  const root = resolve('apps/hub/dist/browser');
  app.use((req, res, next) => {
    req.session = { member };
    if (req.path.startsWith('/proposals')) return res.sendFile(resolve(root, 'index.html'));
    next();
  });
  app.use(express.static(root));
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
});
test.afterAll(async () => { await app?.close(); });
test.beforeEach(() => { reads = 0; publishes = []; member = { proposalRoles: reader }; });
test.afterEach(async ({ page }, info) => {
  if (!page.isClosed() && page.url().startsWith(origin)) {
    await info.attach('evidence', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  }
});
function scenario(title, steps, expected, run) {
  test(title, { annotation: [{ type: 'steps', description: steps }, { type: 'expected', description: expected }] }, run);
}
async function record(actual) {
  await test.info().attach('actual', { body: actual, contentType: 'text/plain' });
}

test.describe('Authentication', () => {
  for (const [id, label, session] of [['01', 'Signed-out visitor', undefined], ['02', 'Hub administrator', { permissions: ['access:manage'] }]]) {
    scenario('PR-' + id + ' · ' + label, 'Open the FDP link without a proposal session.',
      'Require sign-in and preserve the original link.', async ({ page }) => {
        member = session;
        await page.goto(origin + path);
        const link = page.getByRole('link', { name: 'Sign in' });
        await expect(link).toHaveAttribute('href', '/api/v1/auth/login?returnTo=' + encodeURIComponent(path));
        expect(reads).toBe(0);
        await record('Sign-in link retained the FDP path. No document was read.');
      });
  }
  scenario('PR-03 · Session ends', 'Open FDP, remove the session and reload.', 'Clear the document and request sign-in.', async ({ page }) => {
    await page.goto(origin + path);
    await expect(page.getByText('Synthetic review for Standard Life')).toBeVisible();
    member = undefined;
    await page.reload();
    await expect(page.getByText('Sign in')).toBeVisible();
    await expect(page.getByText(/Synthetic review/)).toHaveCount(0);
    await record('Sign-in screen displayed without the previous document.');
  });
});

test.describe('Proposal visibility', () => {
  for (const [id, label, roles, titles] of [
    ['04', 'FDP reader', reader, ['Finance Data Platform']],
    ['05', 'Client reader', ['StandardLife.Reader'], ['Finance Data Platform', 'AI review']],
    ['06', 'Other client', ['Aviva.Reader'], ['Aviva finance']],
    ['07', 'Proposal administrator', ['Proposals.Admin'], ['Finance Data Platform', 'AI review', 'Aviva finance']],
  ]) {
    scenario('PR-' + id + ' · ' + label, 'Open the dashboard with ' + roles[0] + '.', 'Only show ' + titles.join(', ') + '.', async ({ page }) => {
      member = { proposalRoles: roles };
      await page.goto(origin + '/proposals');
      await expect(page.locator('article .detail')).toHaveCount(titles.length);
      const shown = await page.locator('article .detail').evaluateAll(nodes => nodes.map(n => n.firstChild.textContent.trim()));
      await record(shown.join(', '));
      expect(shown).toEqual(titles);
      expect(reads).toBe(0);
    });
  }
  scenario('PR-08 · Mobile navigation', 'At 320px, follow the client link and open FDP.', 'Show the document without horizontal scrolling.', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(origin + '/proposals');
    await page.getByText('Standard Life').click();
    await page.getByText('Finance Data Platform').click();
    await expect(page.getByText('Synthetic review for Standard Life')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await record('FDP opened at 320px with no horizontal overflow.');
  });
});

test.describe('Access boundaries', () => {
  test('only administrators can publish validated content', async ({ request }) => {
    const url = origin + '/api/v1' + path + '/publish';
    const body = { content: { summary: 'Synthetic draft', sections: [] }, version: '"sample-version"' };
    const options = { headers: { origin }, data: body };
    expect((await request.post(url, options)).status()).toBe(403);
    expect(publishes).toHaveLength(0);
    member = { proposalRoles: ['Proposals.Admin'] };
    expect((await request.post(url, { data: body })).status()).not.toBe(201);
    expect(publishes).toHaveLength(0);
    expect((await request.post(url, { headers: { origin }, data: { content: {}, version: null } })).status()).toBe(400);
    expect((await request.post(url, options)).status()).toBe(201);
    expect(publishes).toHaveLength(1);
    expect(publishes[0].version).toBe('"sample-version"');
    expect(publishes[0].actor).toBe('admin');
  });
  test('an unpublished proposal is visible only to an administrator', async ({ request }) => {
    const read = source.read;
    source.read = async () => null;
    try {
      expect((await request.get(origin + '/api/v1' + path)).status()).toBe(404);
      member = { proposalRoles: ['Proposals.Admin'] };
      const response = await request.get(origin + '/api/v1' + path);
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ canPublish: true, contentVersion: null });
    } finally {
      source.read = read;
    }
  });
  for (const [id, label, url] of [['09', 'Another client', '/proposals/aviva/fdp'], ['10', 'Unassigned proposal', '/proposals/standard-life/ai'], ['11', 'Unknown proposal', '/proposals/standard-life/missing']]) {
    scenario('PR-' + id + ' · ' + label, 'Open ' + url + ' as the FDP reader.', 'Return HTTP 404 before loading content.', async ({ page }) => {
      const response = page.waitForResponse(r => r.url() === origin + '/api/v1' + url);
      await page.goto(origin + url);
      const result = await response;
      await record('HTTP ' + result.status() + ' · ' + reads + ' document reads');
      expect(result.status()).toBe(404);
      expect(reads).toBe(0);
      await expect(page.getByText(/unavailable to your account/)).toBeVisible();
    });
  }
  scenario('PR-12 · Role removed', 'Open FDP, then reload with a new session containing no assignments.', 'Deny access without another document read.', async ({ page }) => {
    await page.goto(origin + path);
    await expect(page.getByText(/Synthetic review/)).toBeVisible();
    member = { proposalRoles: [] };
    await page.reload();
    await expect(page.getByText(/unavailable to your account/)).toBeVisible();
    expect(reads).toBe(1);
    await record('Access denied on reload. Only the initial request read the document.');
  });
  scenario('PR-13 · Internal evidence', 'Request the Hub test report as a proposal reader.', 'Reject the request with HTTP 403.', async ({ request }) => {
    const response = await request.get(origin + '/api/v1/test-reports/proposal');
    await record('HTTP ' + response.status());
    expect(response.status()).toBe(403);
  });
  scenario('PR-14 · Metadata privacy', 'Read the proposal index through the API.', 'Exclude other clients, roles and document bodies.', async ({ request }) => {
    const response = await request.get(origin + '/api/v1/proposals');
    expect(await response.json()).toEqual({ preview: false, proposals: [{ client: 'standard-life', name: 'Standard Life', slug: 'fdp', title: 'Finance Data Platform' }] });
    await record('Only the permitted title, client, name and slug were returned.');
  });
});

test.describe('Manage access', () => {
  const endpoint = '/api/v1' + path + '/access';
  const email = 'alex@example.test';
  test.beforeEach(() => {
    member = { proposalRoles: ['Proposals.Admin'] };
    Object.assign(state, { assigned: false, external: false, invitations: 0, audit: [] });
  });
  async function open(page) {
    await page.goto(origin + path);
    await page.getByRole('button', { name: 'Manage access' }).click();
    await expect(page.getByText('Client lead')).toBeVisible();
  }
  scenario('PR-15 · Administrator dialog', 'Open access settings at 320px.', 'Show inherited roles without removal controls.', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await open(page);
    await expect(page.getByText('Inherited · StandardLife.Reader')).toBeVisible();
    await expect(page.getByRole('button', { name: /Remove/ })).toHaveCount(0);
    expect(await page.getByRole('dialog', { name: 'Manage access' }).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await record('Inherited role is read-only and the dialog fits the viewport.');
  });
  scenario('PR-16 · Viewer controls', 'Open the document as a viewer.', 'Hide the management button.', async ({ page }) => {
    member = { proposalRoles: reader };
    await page.goto(origin + path);
    await expect(page.getByText(/Synthetic review/)).toBeVisible();
    await expect(page.getByText('Manage access')).toHaveCount(0);
    await record('Viewer sees the proposal without management controls.');
  });
  scenario('PR-17 · Grant viewer access', 'Search by name and add the matching person.', 'Assign only the viewer role and record the change.', async ({ page }) => {
    await open(page);
    await page.getByLabel('Add a viewer').fill('Alex');
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByRole('button', { name: 'Add viewer' }).click();
    await expect(page.getByText('Viewer · Direct')).toBeVisible();
    expect(state.audit).toEqual(['assigned']);
    await record('Direct viewer listed and assignment audited.');
  });
  scenario('PR-18 · Remove viewer', 'Confirm removal of a direct viewer.', 'Remove that assignment and record the change.', async ({ page }) => {
    state.assigned = true;
    await open(page);
    await page.getByRole('button', { name: 'Remove Alex Morgan' }).click();
    await page.getByRole('button', { name: 'Remove access' }).click();
    await expect(page.getByText('Viewer · Direct')).toHaveCount(0);
    expect(state.audit).toEqual(['removed']);
    await record('Direct grant removed. Client-wide role retained.');
  });
  scenario('PR-19 · Reader API denial', 'Request list, search, grant and removal as a reader.', 'Reject all management requests.', async ({ request }) => {
    member = { proposalRoles: reader };
    for (const [method, suffix] of [['GET',''], ['GET','/people?q=Alex'], ['POST',''], ['DELETE','/any']]) {
      expect((await request.fetch(origin + endpoint + suffix, { method })).status()).toBe(403);
    }
    await record('All four requests returned HTTP 403.');
  });
  scenario('PR-20 · Role boundaries', 'Submit an admin role and delete an inherited assignment.', 'Reject both changes.', async ({ request }) => {
    const headers = { origin };
    expect((await request.post(origin + endpoint, { headers, data: { email, roles: ['Proposals.Admin'] } })).status()).toBe(400);
    expect((await request.delete(origin + endpoint + '/' + inherited, { headers })).status()).toBe(403);
    expect(state.audit).toEqual([]);
    await record('Role override rejected. Inherited assignment preserved.');
  });
  scenario('PR-21 · Duplicate invitations', 'Confirm an external invitation, then submit the same address again.', 'Send only one invitation and create one grant.', async ({ page }) => {
    state.external = true;
    await open(page);
    const add = async () => {
      await page.getByLabel('Add a viewer').fill(email);
      await page.getByRole('button', { name: 'Add viewer' }).click();
    };
    await add();
    await expect(page.getByText('Send invitation')).toBeVisible();
    expect(state.invitations).toBe(0);
    await page.getByText('Send invitation').click();
    await expect(page.getByText('Viewer · Direct')).toBeVisible();
    await add();
    await expect(page.getByText('This person already has access.')).toBeVisible();
    expect(state.invitations).toBe(1);
    expect(state.audit).toEqual(['invited', 'assigned']);
    await record('One simulated invitation and one role assignment.');
  });
});
