import { expect, test } from '@playwright/test';
import { saveEvidence } from './evidence.mjs';

const app = {
  id: 'demo-notes', name: 'Demo Notes', profile: 'experience',
  repositoryUrl: 'https://github.com/example/demo-notes',
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/session') {
      return route.fulfill({ json: { mode: 'local', signedIn: true, permissions: ['catalogue:read'] } });
    }
    if (path === '/api/v1/apps') return route.fulfill({ json: [app] });
    if (path === '/api/v1/health') return route.fulfill({ json: { status: 'ok', mode: 'local-development' } });
    if (path === '/api/v1/operations') {
      return route.fulfill({ json: {
        checkedAt: '2026-12-01T14:00:00.000Z',
        authMode: 'local',
        registry: 'healthy',
        releaseStorage: { status: 'disabled', live: null },
        deployment: {
          kind: 'artifact', commit: 'abcdef1234567890abcd1234567890abcd123456', dirty: false,
          builtAt: '2026-12-01T12:00:00.000Z', startedAt: '2026-12-01T13:00:00.000Z',
          revision: 'local-test-fixture', deployedAt: '2026-12-01T13:00:00.000Z',
        },
      } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
});

test('PW-01 public landing exposes its menu and demo links', async ({ page }, testInfo) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link')).toHaveCount(4);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Develop, review and release/);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', /favicon\.ico/);
  const favicon = await page.request.get('/favicon.ico');
  expect(favicon.ok()).toBeTruthy();
  expect((await favicon.body()).readUInt16LE(2)).toBe(1);
  await expect(page.getByRole('search')).toHaveCount(0);
  await saveEvidence(page, testInfo, 'hub-landing');
  await nav.getByRole('link', { name: 'Demo' }).click();
  await expect(page).toHaveURL(/#demo$/);
  await expect(page.getByRole('link', { name: 'View the versioned preview' })).toBeVisible();
});

test('PW-02 workspace sidebar and search find pages and catalogue entries', async ({ page }, testInfo) => {
  await page.goto('/?view=catalogue');
  const nav = page.getByRole('navigation', { name: 'Workspace navigation' });
  await expect(nav.getByRole('link', { name: 'Catalogue' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Open repository for Demo Notes' })).toHaveAttribute('href', app.repositoryUrl);
  const search = page.getByRole('searchbox', { name: 'Search workspace' });
  await search.fill('architecture');
  await expect(page.getByRole('list', { name: 'Search destinations' }).getByRole('link', { name: 'Architecture', exact: true })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-workspace-search');
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: 'Architecture', exact: true })).toBeVisible();

  await search.fill('Demo Notes');
  await page.getByRole('link', { name: 'Find “Demo Notes” in the catalogue' }).click();
  await expect(page.getByRole('searchbox', { name: 'Find an application' })).toHaveValue('Demo Notes');
  await expect(page.getByRole('heading', { name: 'Demo Notes' })).toBeVisible();
});

test('PW-03 testing dashboard groups cases and filters by execution status', async ({ page }, testInfo) => {
  await page.goto('/?view=testing');
  await expect(page.getByRole('heading', { name: 'Test cases by area' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Playwright evidence' })).toBeVisible();

  const groups = page.locator('.test-group');
  const totals = page.locator('.test-summary');
  const total = (await totals.locator('dd').allTextContents()).reduce((sum, count) => sum + Number(count), 0);
  const cases = groups.locator('summary');
  const headings = groups.getByRole('heading', { level: 3 });
  const areas = [
    'Build & delivery', 'Catalogue & Hub', 'Identity & access', 'Application releases',
    'Operations', 'Provisioning & Studio', 'Business apps',
  ];
  await expect(headings).toHaveCount(areas.length);
  for (const [index, area] of areas.entries()) {
    await expect(headings.nth(index)).toHaveAccessibleName(area);
  }
  await expect(cases).toHaveCount(total);
  const buildGroup = page.getByRole('region', { name: 'Build & delivery' });
  const catalogueGroup = page.getByRole('region', { name: 'Catalogue & Hub' });
  const buildBox = await buildGroup.boundingBox();
  const catalogueBox = await catalogueGroup.boundingBox();
  expect(buildBox.y).toEqual(catalogueBox.y);
  expect(buildBox.x + buildBox.width).toBeLessThan(catalogueBox.x);
  await saveEvidence(page, testInfo, 'hub-testing');

  const buildCase = buildGroup.locator('summary').filter({ hasText: 'Install locked dependencies' });
  const evidence = buildGroup.getByRole('link', { name: 'Evidence for Install locked dependencies' });
  await expect(evidence).toBeHidden();
  await buildCase.press('Enter');
  await expect(evidence).toBeVisible();
  await expect(buildGroup.getByText('BUILD-01 · GitHub Actions')).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-testing-case');

  const filter = page.getByRole('combobox', { name: 'Execution status' });
  for (const status of ['Passed', 'Failed', 'Pending', 'Blocked']) {
    const count = Number(await totals.locator(`[data-status="${status}"] dd`).textContent());
    await filter.selectOption(status);
    await expect(cases).toHaveCount(count);
    await expect(cases.locator('[data-status]')).toHaveText(Array(count).fill(status));
    const empty = page.getByText('No test cases match this status.');
    if (count === 0) await expect(empty).toBeVisible();
    else await expect(empty).toBeHidden();
  }
  await filter.selectOption('');
  await expect(cases).toHaveCount(total);
});

test('PW-04 operations reports health and the running revision', async ({ page }, testInfo) => {
  await page.goto('/?view=operations');
  await expect(page.getByText('Responding', { exact: true })).toBeVisible();
  await expect(page.getByText('Healthy', { exact: true })).toBeVisible();
  await expect(page.getByText('Disabled', { exact: true })).toBeVisible();
  await expect(page.getByText('local-test-fixture', { exact: true })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-operations');
});

test('PW-05 architecture shows platform and independent release flows', async ({ page }, testInfo) => {
  await page.goto('/?view=architecture');
  await expect(page.getByRole('heading', { name: 'Platform request path' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'PostgreSQL' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Independent app release path' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Versioned preview' })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-architecture');
});
