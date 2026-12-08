import { expect, test } from '@playwright/test';
import { saveEvidence } from './evidence.mjs';

const app = {
  id: 'demo-notes', name: 'Demo Notes', kind: 'page', backend: false,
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

test('root route opens the public offerings landing page', async ({ page }) => {
  await page.route('**/api/v1/drive/articles/offerings', route =>
    route.fulfill({ json: { article: { title: 'Finance, data and AI engineering' } } }),
  );

  await page.goto('/?campaign=test#contact');
  await expect(page).toHaveURL('/landing?campaign=test#contact');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Finance, data and AI engineering');
  await expect(page.getByRole('banner')).toHaveCount(1);
});

test('landing footer shows the public directory on desktop and mobile', async ({ page }) => {
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: { article: {
    title: 'Finance, data and AI engineering',
    sections: [
      { id: 'fde', heading: 'How we work', entries: [] },
      { id: 'team', heading: 'Team' },
    ],
  } } }));
  await page.route('**/api/v1/client-logos', route => route.fulfill({ json: [] }));
  await page.goto('/landing');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: /Powered by Limestreet engine/ })).toHaveAttribute('href', '/limestreet');
  await expect(footer.getByRole('link', { name: /Finance Data Platform/ })).toHaveAttribute('target', '_blank');
  await expect(footer.getByRole('link', { name: 'Articles' })).toHaveAttribute('href', '/articles');

  const expected = await page.locator('.catalogue-rail a').evaluateAll(links =>
    links.map(link => link.getAttribute('href')).sort(),
  );
  expect(expected.length).toBeGreaterThan(0);
  const actual = await footer.locator('nav[aria-label="Public applications"] a, nav[aria-label="Public services"] a').evaluateAll(links =>
    links.map(link => link.getAttribute('href')).sort(),
  );
  expect(actual).toEqual(expected);

  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const links = footer.locator('nav[aria-label="Public applications"] a, nav[aria-label="Public services"] a');
    for (const link of await links.all()) await expect(link).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  }
  await footer.getByRole('link', { name: 'Finance Data Foundation' }).focus();
  await expect(footer.getByRole('link', { name: 'Finance Data Foundation' })).toBeFocused();
  await footer.getByRole('link', { name: 'Contact', exact: true }).click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.locator('#contact')).toBeInViewport();
});

test('PW-01 public landing offers one sign-in path and the platform diagram', async ({ page }, testInfo) => {
  const apiRequests = [];
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    apiRequests.push(path);
    return path === '/api/v1/client-logos' ? route.fulfill({ json: [] }) : route.abort();
  });
  await page.goto('/limestreet');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Your connected platform/);
  const links = page.locator('a[href]:not([href="/limestreet"])');
  await expect(links).not.toHaveCount(0);
  for (const href of await links.evaluateAll(anchors => anchors.map(anchor => anchor.getAttribute('href')))) {
    expect(href).toMatch(/^(\/catalogue|\/apps\/[a-z0-9-]+)$/);
  }
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
  await expect(page.getByRole('figure', { name: /Cloud platform .* Data platform .* Oracle Fusion/ })).toBeVisible();
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', /favicon\.ico/);
  const favicon = await page.request.get('/favicon.ico');
  expect(favicon.ok()).toBeTruthy();
  expect((await favicon.body()).readUInt16LE(2)).toBe(1);
  await expect(page.getByRole('search')).toHaveCount(0);
  await saveEvidence(page, testInfo, 'hub-landing');
  expect(apiRequests).toEqual(['/api/v1/client-logos']);
});

test('PW-01b each application card opens its own page', async ({ page }) => {
  await page.route('**/api/v1/**', route => route.abort());
  await page.goto('/limestreet');
  await page.getByRole('link', { name: 'Finance Assure' }).click();
  await expect(page).toHaveURL(/\/apps\/finance-assure$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Finance Assure');
  await expect(page).toHaveTitle('Finance Assure · Limestreet');
  await page.goto('/apps/unknown');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Application not found');
});

test('PW-02 workspace sidebar and search find pages and catalogue entries', async ({ page }, testInfo) => {
  await page.goto('/?view=catalogue');
  await expect(page).toHaveURL(/\/catalogue$/);
  const nav = page.getByRole('navigation', { name: 'Workspace navigation' });
  await expect(page.getByRole('banner').getByText('Local development')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Catalogue' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Open repository for Demo Notes' })).toHaveAttribute('href', app.repositoryUrl);
  const main = page.getByRole('main');
  const expandedWidth = (await main.boundingBox()).width;
  const expandedNavWidth = (await nav.boundingBox()).width;
  const sidebar = page.getByRole('complementary');
  const collapse = sidebar.getByRole('button', { name: 'Collapse workspace navigation' });
  const expand = sidebar.getByRole('button', { name: 'Expand workspace navigation' });
  const collapseBox = await collapse.boundingBox();
  const viewportBottom = page.viewportSize().height;
  expect(collapseBox.y + collapseBox.height).toBeCloseTo(viewportBottom - 16, 0);
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await expect(collapse.locator('.material-icons-outlined')).toHaveText('first_page');
  await saveEvidence(page, testInfo, 'hub-sidebar-expanded');

  await collapse.click();
  await expect(nav).toBeVisible();
  await expect.poll(async () => (await nav.boundingBox()).width).toBeLessThan(expandedNavWidth);
  const catalogueLink = nav.getByRole('link', { name: 'Catalogue' });
  await expect(catalogueLink).toHaveAttribute('data-tooltip', 'Catalogue');
  await expect(catalogueLink.getByText('Catalogue')).toBeHidden();
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(expand.locator('.material-icons-outlined')).toHaveText('last_page');
  const expandBox = await expand.boundingBox();
  expect(expandBox.y + expandBox.height).toBeCloseTo(viewportBottom - 16, 0);
  await expect.poll(async () => (await main.boundingBox()).width).toBeGreaterThan(expandedWidth);
  await page.mouse.move(0, 0);
  await saveEvidence(page, testInfo, 'hub-sidebar-collapsed');
  await nav.getByRole('link', { name: 'Architecture' }).click();
  await expect(page.getByRole('heading', { name: 'Architecture', exact: true })).toBeVisible();
  await expect(expand).toBeVisible();
  await catalogueLink.click();
  await expect(catalogueLink).toHaveAttribute('aria-current', 'page');
  await expand.click();
  await expect(catalogueLink.getByText('Catalogue')).toBeVisible();
  await nav.getByRole('link', { name: 'Catalogue' }).press('Escape');
  await expect(expand).toBeFocused();
  await expand.press('Enter');
  await expect(nav).toBeVisible();

  const search = page.getByRole('searchbox', { name: 'Search workspace' });
  await search.fill('architecture');
  await expect(page.getByRole('list', { name: 'Search destinations' }).getByRole('link', { name: 'Architecture', exact: true })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-workspace-search');
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: 'Architecture', exact: true })).toBeVisible();

  await search.fill('Demo Notes');
  await page.getByRole('link', { name: 'Find “Demo Notes” in the catalogue' }).click();
  await expect(page).toHaveURL(/\/catalogue\?q=Demo%20Notes$/);
  await expect(page.getByRole('searchbox', { name: 'Find a page or application' })).toHaveValue('Demo Notes');
  await expect(page.getByRole('heading', { name: 'Demo Notes' })).toBeVisible();
});

test('PW-02c registrars add applications in a dialog and delete them after confirmation', async ({ page }, testInfo) => {
  let apps = [app];
  const requests = [];
  await page.route('**/api/v1/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/auth/session') {
      return route.fulfill({ json: { mode: 'local', signedIn: true, permissions: ['catalogue:read', 'catalogue:register'] } });
    }
    if (path === '/api/v1/apps' && request.method() === 'POST') {
      const record = request.postDataJSON();
      requests.push('POST ' + record.id + ' kind:' + record.kind);
      apps = [...apps, record];
      return route.fulfill({ status: 201, json: record });
    }
    if (path === '/api/v1/apps') return route.fulfill({ json: apps });
    if (path.startsWith('/api/v1/apps/') && request.method() === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/v1/apps/'.length));
      requests.push('DELETE ' + id);
      apps = apps.filter(item => item.id !== id);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/catalogue');
  const toolbar = page.locator('.catalogue-toolbar');
  await expect(toolbar.getByRole('searchbox', { name: 'Find a page or application' })).toBeVisible();
  await expect(toolbar.getByRole('combobox', { name: 'Type' })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-catalogue');

  await toolbar.getByRole('button', { name: 'Add page or application' }).click();
  const addDialog = page.getByRole('dialog', { name: 'Add a page or application' });
  await expect(addDialog).toBeVisible();
  await expect(addDialog.getByLabel('Name')).toBeFocused();
  await addDialog.getByLabel('Name').fill('Crème Ledger');
  await expect(addDialog.getByLabel('ID', { exact: true })).toHaveValue('creme-ledger');
  await expect(addDialog.getByLabel('Type', { exact: true })).toHaveValue('application');
  await addDialog.getByLabel('Type', { exact: true }).selectOption({ value: 'page' });
  await saveEvidence(page, testInfo, 'hub-catalogue-add');
  await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(addDialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Crème Ledger was added.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Crème Ledger' })).toBeVisible();
  await expect(page.locator('.catalogue-list .app-kind')).toHaveText(['Page', 'Page']);

  await page.getByRole('button', { name: 'Delete Demo Notes' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete Demo Notes?' });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await saveEvidence(page, testInfo, 'hub-catalogue-delete');
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  expect(requests).toEqual(['POST creme-ledger kind:page']);

  await page.getByRole('button', { name: 'Delete Demo Notes' }).click();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Demo Notes' })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Demo Notes was deleted.' })).toBeVisible();
  expect(requests).toEqual(['POST creme-ledger kind:page', 'DELETE demo-notes']);
});

test('PW-02d readers see no add or delete controls', async ({ page }) => {
  await page.goto('/catalogue');
  await expect(page.getByRole('heading', { name: 'Demo Notes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add page or application' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete Demo Notes' })).toHaveCount(0);
});

test('PW-02b each catalogue entry links to its own setup page with copyable commands', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const portal = { id: 'programme-portal', name: "Programme's Portal", kind: 'application', backend: true };
  await page.route('**/api/v1/apps', route => route.fulfill({ json: [app, portal] }));
  await page.goto('/catalogue');

  await page.getByRole('link', { name: "Set up Programme's Portal" }).click();
  await expect(page).toHaveURL(/\/catalogue\/programme-portal\/setup$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Set up Programme's Portal");
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', { name: 'Catalogue' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Set up with your agent', 'Before you start', 'Local development', 'Azure staging']);
  await page.getByRole('button', { name: 'Copy command: Install the skill' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('npx skills add limestreet-platform/platform --skill limestreet-app');
  await page.getByRole('button', { name: 'Copy agent prompt' }).click();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain('Use the limestreet-app skill to set up the Limestreet application "Programme\'s Portal".');
  expect(prompt).toContain('- Application ID: programme-portal\n- Type: application, with its own repository, API and PostgreSQL database');
  expect(prompt).toContain('- Repository: none yet');
  expect(prompt).toMatch(/- Setup guide: http:\/\/127\.0\.0\.1:\d+\/catalogue\/programme-portal\/setup/);
  expect(prompt).toContain('Ask me before you push to GitHub, create Azure resources or deploy.');
  const steps = page.locator('.setup-section:not(.setup-agent) .setup-steps');
  await expect(steps.nth(2)).toHaveAttribute('start', '6');
  const setup = "node scripts/setup-app.mjs --backend programme-portal 'Programme'\\''s Portal'";
  await expect(steps.locator('code').nth(1)).toHaveText(setup);
  await expect(steps.getByText('gh repo create limestreet-platform/programme-portal', { exact: false })).toBeVisible();
  const azure = "npm run app:azure -- programme-portal 'Programme'\\''s Portal' --repo limestreet-platform/programme-portal";
  await expect(steps.getByText(azure, { exact: true })).toBeVisible();
  await expect(steps.getByText(azure + ' --yes', { exact: true })).toBeVisible();
  await expect(page.getByText('https://programme-portal.<your domain>', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Copy command: Create the app repository' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(setup);
  await page.screenshot({ path: process.env.SETUP_SCREENSHOT ?? testInfo.outputPath('setup.png'), fullPage: true });

  await page.goto('/catalogue/demo-notes/setup');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up Demo Notes');
  await expect(page.getByText('Build this page in the Hub and ship it with the platform.')).toBeVisible();
  await expect(page.locator('.setup-prompt-text')).toContainText('Use the limestreet-app skill to build the Limestreet page "Demo Notes"');
  await expect(page.locator('.setup-prompt-text')).toContainText('- Type: page, a Hub route with no repository, sign-in or database');
  await expect(page.locator('.setup-prompt-text')).toContainText('Work on a page/demo-notes branch');
  await expect(page.locator('.setup-prompt-text')).not.toContainText('Azure staging plan');
  const pageSteps = page.locator('.setup-section:not(.setup-agent) .setup-steps');
  await expect(pageSteps.locator('code')).toHaveText([
    'node --version && git --version && gh auth status',
    'git switch -c page/demo-notes',
    "node scripts/setup-page.mjs demo-notes 'Demo Notes'",
    'npm run dev:api',
    'npm run dev:hub',
    'npm run build -w @limestreet/hub && npm test',
    "git add apps/hub/src/pages && git commit -m 'feat: add the Demo Notes page' && gh pr create --fill",
  ]);
  await expect(pageSteps.nth(3)).toHaveAttribute('start', '7');
  await expect(page.getByRole('heading', { name: 'Install the skill' })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Push to GitHub' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Azure staging' })).toHaveCount(0);

  await page.goto('/catalogue/missing-app/setup');
  await expect(page.getByText('Nothing with this ID is in the catalogue.')).toBeVisible();
});

test('PW-03 testing dashboard groups cases and filters by execution status', async ({ page }, testInfo) => {
  await page.goto('/?view=testing');
  const title = page.getByRole('heading', { name: 'Testing dashboard', level: 1 });
  await expect(title).toHaveCSS('font-size', '22px');
  await expect(title.locator('.material-icons-outlined')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Test cases by area' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Playwright evidence' })).toBeVisible();

  const groups = page.locator('.test-group');
  const legend = page.getByRole('region', { name: 'Status legend' });
  await expect(legend).toBeVisible();
  await expect(legend.locator('dt')).toHaveText([
    'checkPassed', 'closeFailed', 'schedulePending', 'remove_circle_outlineBlocked',
  ]);
  const totals = legend.locator('dl');
  const total = (await totals.locator('dd').allTextContents()).reduce((sum, count) => sum + Number(count), 0);
  const cases = groups.getByRole('button');
  const headings = groups.getByRole('heading', { level: 3 });
  const areas = [
    'Build & delivery', 'Catalogue & Hub', 'Identity & access',
    'Releases & operations', 'Provisioning & app runtimes',
  ];
  await expect(headings).toHaveCount(areas.length);
  for (const [index, area] of areas.entries()) {
    await expect(headings.nth(index)).toHaveAccessibleName(area);
  }
  await expect(cases).toHaveCount(total);
  const buildGroup = page.getByRole('region', { name: 'Build & delivery' });
  const positions = await groups.evaluateAll(boxes => boxes.map(box => ({
    top: box.getBoundingClientRect().top,
    left: box.getBoundingClientRect().left,
    right: box.getBoundingClientRect().right,
  })));
  for (const [index, box] of positions.entries()) {
    expect(box.top).toBe(positions[0].top);
    if (index > 0) expect(box.left).toBeGreaterThan(positions[index - 1].right);
  }
  const row = page.getByRole('region', { name: 'Test areas', exact: true });
  expect(await row.evaluate(element => element.scrollWidth)).toBe(await row.evaluate(element => element.clientWidth));
  await expect(headings.last()).toBeInViewport({ ratio: 1 });
  await saveEvidence(page, testInfo, 'hub-testing');

  await page.setViewportSize({ width: 1152, height: 900 });
  expect(await row.evaluate(element => element.scrollWidth)).toBeGreaterThan(await row.evaluate(element => element.clientWidth));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1152);
  await row.press('ArrowRight');
  await groups.last().scrollIntoViewIfNeeded();
  await expect.poll(() => row.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(groups.last()).toBeInViewport();
  await row.evaluate(element => {
    element.scrollTo(0, 0);
    element.blur();
    window.scrollTo(0, 0);
  });
  await page.setViewportSize({ width: 1440, height: 900 });

  const buildCase = buildGroup.getByRole('button', { name: /Install locked dependencies/ });
  const dialog = page.getByRole('dialog', { name: 'Install locked dependencies' });
  const evidence = dialog.getByRole('link', { name: 'Evidence for Install locked dependencies' });
  await expect(evidence).toBeHidden();
  await expect(buildCase.getByRole('img', { name: 'Passed' })).toHaveText('check');
  const caseTitle = buildCase.getByText('Install locked dependencies');
  await expect(caseTitle).toHaveCSS('font-weight', '400');
  await expect(caseTitle).toHaveCSS('line-height', '16.25px');
  await expect(buildCase).not.toContainText('Passed');
  await buildCase.click();
  await expect(dialog).toBeVisible();
  await expect(evidence).toBeVisible();
  await expect(dialog.getByText('BUILD-01', { exact: true })).toBeVisible();
  await expect(dialog.getByText('GitHub Actions', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Clean npm ci completed', { exact: false })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-testing-case');

  const close = dialog.getByRole('button', { name: 'Close test case' });
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(buildCase).toBeFocused();

  await buildCase.press('Enter');
  await expect(close).toBeFocused();
  await close.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(buildCase).toBeFocused();

  const filter = page.getByRole('combobox', { name: 'Execution status' });
  for (const status of ['Passed', 'Failed', 'Pending', 'Blocked']) {
    const count = Number(await totals.locator(`[data-status="${status}"] dd`).textContent());
    await filter.selectOption(status);
    await expect(cases).toHaveCount(count);
    await expect(cases.getByRole('img', { name: status, exact: true })).toHaveCount(count);
    const empty = page.getByText('No test cases match this status.');
    if (count === 0) await expect(empty).toBeVisible();
    else await expect(empty).toBeHidden();
  }
  await filter.selectOption('');
  await expect(cases).toHaveCount(total);
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.evaluate(() => window.scrollTo(0, 160));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const sidebarToggle = page.getByRole('button', { name: 'Collapse workspace navigation' });
  const toggleBox = await sidebarToggle.boundingBox();
  expect(toggleBox.y + toggleBox.height).toBeCloseTo(684, 0);
  await sidebarToggle.click();

  await page.setViewportSize({ width: 1440, height: 1440 });
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await saveEvidence(page, testInfo, 'hub-testing-full-row');
});

test('PW-04 operations reports health and the running revision', async ({ page }, testInfo) => {
  await page.goto('/operations');
  await expect(page.getByText('Responding', { exact: true })).toBeVisible();
  await expect(page.getByText('Healthy', { exact: true })).toBeVisible();
  await expect(page.getByText('Disabled', { exact: true })).toBeVisible();
  await expect(page.getByText('local-test-fixture', { exact: true })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-operations');
});

test('PW-05 architecture shows platform and independent release flows', async ({ page }, testInfo) => {
  await page.goto('/architecture');
  await expect(page.getByRole('heading', { name: 'Platform request path' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'PostgreSQL' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Independent app release path' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Versioned preview' })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-architecture');
});

test('PW-05b pages use top-level URLs and old view links redirect with their parameters', async ({ page }) => {
  await page.goto('/?view=operations&from=bookmark#health');
  await expect(page).toHaveURL(/\/operations\?from=bookmark#health$/);
  await expect(page.getByText('local-test-fixture', { exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Workspace navigation' });
  await expect(navigation.getByRole('link', { name: 'Operations' })).toHaveAttribute('aria-current', 'page');
  await expect(navigation.getByRole('link', { name: 'Architecture' })).toHaveAttribute('href', '/architecture');
  await expect(navigation.getByRole('link', { name: 'Articles' })).toHaveAttribute('href', '/articles');
  const labels = list => navigation.getByRole('list', { name: list, exact: true }).getByRole('link')
    .evaluateAll(links => links.map(link => link.querySelector('span:not([aria-hidden])').textContent));
  expect(await labels('Workspace')).toEqual(['Catalogue']);
  expect(await labels('Pages')).toEqual(['Articles']);
  expect(await labels('Platform')).toEqual(['Testing', 'Releases', 'Architecture', 'Drive', 'Plan & progress', 'Operations']);
});

test('PW-05c plan and releases pages load on their own routes and publishers confirm a promotion', async ({ page }) => {
  await page.goto('/progress');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan & progress');
  await expect(page.getByRole('link', { name: 'Testing dashboard' })).toHaveAttribute('href', '/testing');

  const current = 'a'.repeat(40);
  const preview = 'b'.repeat(40);
  const posts = [];
  await page.route('**/api/v1/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/auth/session') {
      return route.fulfill({ json: { mode: 'local', signedIn: true, permissions: ['catalogue:read', 'release:publish'] } });
    }
    if (path === '/api/v1/releases') {
      return route.fulfill({ json: {
        enabled: true, liveUrl: 'https://studio.example', pointer: { current, previous: null },
        previews: [{ commit: preview, url: 'https://preview.example', at: '2026-12-01T12:00:00.000Z' }],
        history: [{ id: '1', at: '2026-12-01T11:00:00.000Z', current, previous: null, action: 'pointer' }],
      } });
    }
    if (path === '/api/v1/releases/promote') {
      posts.push(request.postDataJSON());
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/releases');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Releases');
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', { name: 'Releases' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Promote' }).click();
  const confirm = page.getByRole('group', { name: 'Confirm release change' });
  await expect(confirm.getByRole('button', { name: 'Confirm' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Live release updated.' })).toBeVisible();
  expect(posts).toEqual([{ commit: preview, expectedCurrent: current }]);
});

test('PW-07 workspace requires a session and catalogue access', async ({ page }, testInfo) => {
  const anonymous = { mode: 'oidc', signedIn: false, permissions: [] };
  let session = anonymous;
  const apiRequests = [];
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    apiRequests.push(path);
    if (path === '/api/v1/auth/session') {
      return route.fulfill({ json: session });
    }
    if (path === '/api/v1/auth/logout' && route.request().method() === 'POST') {
      session = anonymous;
      return route.fulfill({ status: 204 });
    }
    return route.abort();
  });

  await page.goto('/limestreet');
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/api/v1/auth/login?view=catalogue');
  for (const view of ['catalogue', 'progress', 'operations', 'testing', 'releases', 'architecture']) {
    await page.goto('/?view=' + view);
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Sign in to Limestreet');
    await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/api/v1/auth/login?view=' + view);
    await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeHidden();
    await expect(page.getByRole('search')).toBeHidden();
  }
  const topbar = page.getByRole('banner');
  await expect(topbar.locator('.account-name')).toHaveCount(0);
  expect(new Set(apiRequests)).toEqual(new Set(['/api/v1/client-logos', '/api/v1/auth/session']));
  await saveEvidence(page, testInfo, 'hub-sign-in');

  session = { ...anonymous, signedIn: true };
  await page.reload();
  await expect(page.getByText('Your account does not have catalogue access.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeHidden();
  await expect(page.getByRole('search')).toBeHidden();

  await expect(topbar.getByText('Signed-in user')).toBeVisible();

  session = { ...anonymous, signedIn: true, displayName: 'Morgan Lee', permissions: ['catalogue:read'] };
  await page.goto('/?view=testing');
  await expect(topbar.getByText('Morgan Lee')).toBeVisible();
  const signOut = topbar.getByRole('button', { name: 'Sign out' });
  await expect(signOut).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-signed-in-user');

  await signOut.click();
  await expect(page).toHaveURL('/limestreet');
  await expect(topbar.getByText('Morgan Lee')).toHaveCount(0);
  await expect(signOut).toHaveCount(0);
});

test('PW-09 publishers add, invite and remove people from the access page', async ({ page }, testInfo) => {
  const hub = '93946bd4-8c1c-4ce2-9643-e6cd13c7402d';
  let assignments = [
    { id: 'assignmentSam000000000000', principalId: 'user-2', principalType: 'User', name: 'Sam Reader', email: 'sam@example.com', role: 'reader' },
  ];
  const posts = [];
  const deletes = [];
  await page.route('**/api/v1/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/auth/session') {
      return route.fulfill({ json: { mode: 'oidc', signedIn: true, displayName: 'Pat Publisher', permissions: ['catalogue:read', 'access:manage'] } });
    }
    if (path === '/api/v1/access') {
      return route.fulfill({ json: {
        enabled: true,
        apps: [{
          id: hub, name: 'Lime Street Staging', assignments,
          roles: [
            { id: 'r1', value: 'publisher', name: 'Publisher', description: 'Publish releases and manage the platform' },
            { id: 'r2', value: 'reader', name: 'Reader', description: 'View the catalogue' },
          ],
        }],
        recent: [{ id: '1', actor: 'Pat Publisher', action: 'assigned', appId: hub, person: 'Sam Reader', role: 'reader', at: '2026-12-05T12:00:00.000Z' }],
      } });
    }
    if (path === '/api/v1/access/assignments' && request.method() === 'POST') {
      const body = request.postDataJSON();
      posts.push(body);
      if (!body.invite) return route.fulfill({ status: 404, json: { statusCode: 404, code: 'user-not-found', message: 'not found' } });
      return route.fulfill({ json: { user: { id: 'guest-1', name: body.email, email: body.email }, invited: true, added: body.roles, unchanged: [] } });
    }
    if (path.startsWith('/api/v1/access/assignments/') && request.method() === 'DELETE') {
      deletes.push(path);
      assignments = [];
      return route.fulfill({ json: { removed: true } });
    }
    return route.fulfill({ status: 404, json: {} });
  });

  await page.goto('/access');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('People & access');
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', { name: 'People & access' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('list', { name: 'Lime Street Staging access' }).getByText('Sam Reader')).toBeVisible();
  await expect(page.getByText('Pat Publisher gave Sam Reader reader in Lime Street Staging')).toBeVisible();

  const add = page.getByRole('button', { name: 'Add access' });
  await page.getByLabel('Email').fill('new.person@partner.com');
  await expect(add).toBeDisabled();
  await page.getByRole('checkbox', { name: /Reader/ }).check();
  await page.getByRole('checkbox', { name: /Publisher/ }).check();
  await add.click();
  const invite = page.getByRole('group', { name: 'Invite guest' });
  await expect(invite.getByRole('status')).toContainText('new.person@partner.com is not in your directory yet.');
  await saveEvidence(page, testInfo, 'hub-access-invite');
  await invite.getByRole('button', { name: 'Invite and add' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Invitation sent to new.person@partner.com.' })).toBeVisible();
  expect(posts).toEqual([
    { appId: hub, email: 'new.person@partner.com', roles: ['reader', 'publisher'], invite: false },
    { appId: hub, email: 'new.person@partner.com', roles: ['reader', 'publisher'], invite: true },
  ]);

  await page.getByRole('button', { name: 'Remove reader from Sam Reader' }).click();
  await page.getByRole('group', { name: 'Confirm removing Sam Reader' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Nobody has a role in this application yet.')).toBeVisible();
  expect(deletes).toEqual(['/api/v1/access/assignments/' + hub + '/assignmentSam000000000000']);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Add access' })).toBeVisible();
  await saveEvidence(page, testInfo, 'hub-access-mobile');
});
