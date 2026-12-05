import { expect, test } from '@playwright/test';
import { offeringsArticle } from '../../apps/control-api/dist/offerings.js';

const slug = 'month-end-close-ai-explainer';
const path = '/articles/' + slug;
const endpoint = '**/api/v1/drive/articles/' + slug;
const article = {
  title: 'Explaining the close',
  modern_ai_toolkit: [{
    name: 'Retrieval', role: 'Find supporting records.',
    insurance_finance_example: 'Retrieve the signed reserve paper.',
  }],
  scenario: { issue: 'A balance changed.', user_question: 'Which entries explain the change?' },
  illustrative_response: 'The reserve journal explains the change.',
  evidence_paths: [{ name: 'Ledger', data: ['Compare balances.'] }],
  investigation_steps: [{
    name: 'Compare periods', action: 'Check the journal against the ledger.',
    technical_detail: 'Match the reporting period and legal entity.',
  }],
  controls_and_design_principles: ['Obtain an independent review.'],
  pyramid_summary: { main_point: 'The finance owner reviews the explanation.' },
};
const sourceUrl = 'https://drive.google.com/open?id=test-source';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/client-logos', route => route.fulfill({ json: [] }));
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: false, permissions: [] } }));
});

async function expectDifferentiatorsBelowDescriptions(section) {
  const gaps = await section.locator('.offering-difference').evaluateAll(details => details.map(detail => {
    const column = detail.closest('li');
    const descriptionText = document.createRange();
    descriptionText.selectNodeContents(column.querySelector('.offering-description'));
    return {
      label: column.querySelector('h3').textContent,
      gap: detail.getBoundingClientRect().top - descriptionText.getBoundingClientRect().bottom,
    };
  }));
  expect(gaps.length).toBeGreaterThan(0);
  for (const { label, gap } of gaps) {
    expect(gap, `Space below the rendered description for ${label}`).toBeGreaterThan(0);
  }
}

test('offerings show bulleted differentiators and each section fits on one desktop row', async ({ page }) => {
  const contacts = Object.fromEntries([1, 2, 3, 4, 5].map(i => ['Example firm ' + i, 'Example contact ' + i]));
  const payload = offeringsArticle(JSON.stringify(contacts));
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: payload }));
  await page.goto('/articles/offerings');

  await expect(page.getByRole('heading', { name: 'AI-driven enterprise solutions', level: 1 })).toBeVisible();
  await expect(page.locator('.article-intro .subtitle')).toBeVisible();
  await expect(page.locator('#section-offerings > h2')).toHaveClass(/visually-hidden/);
  await expect(page.locator('#section-clients').getByText('Local only', { exact: true })).toBeVisible();
  await expect(page.locator('#section-clients .local-client-list dt')).toHaveText(Object.keys(contacts));
  await expect(page.locator('#section-clients .local-client-list dd')).toHaveText(Object.values(contacts));
  await expect(page.getByText('On this page', { exact: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  for (const { id, entries } of payload.article.sections) {
    const section = page.locator('#section-' + id);
    if (id === 'clients') continue;
    if (entries.every(entry => entry.logo)) {
      const logos = section.locator('.app-logos > li');
      await expect(logos).toHaveCount(entries.length);
      const sources = await logos.locator('img').evaluateAll(images => images.map(image => image.getAttribute('src')));
      expect(sources).toEqual(entries.map(entry => `/assets/brands/${entry.logo}.svg`));
      await expect(logos.locator('span')).toHaveText(entries.map(entry => entry.label));
      continue;
    }
    const items = section.locator(':scope > ul > li');
    await expect(items).toHaveCount(entries.length);
    await expect(items.getByRole('heading', { level: 3 })).toHaveText(entries.map(entry => entry.label));
    await expect(items.locator('.material-icons-outlined[aria-hidden="true"]')).toHaveCount(entries.length);
    await expect(items.getByText(/^Key differentiators?$/i)).toHaveCount(id === 'offerings' ? 4 : 0);
    if (id === 'offerings') {
      for (const [index, entry] of entries.entries()) {
        const bullets = items.nth(index).locator('ul > li');
        await expect(bullets).toHaveText(entry.differentiators);
        await expect(bullets.first()).not.toHaveCSS('list-style-type', 'none');
      }
    }

    const bounds = await items.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    for (const [index, box] of bounds.entries()) {
      expect(box.top).toBe(bounds[0].top);
      if (index > 0) expect(box.left).toBeGreaterThan(bounds[index - 1].right);
    }
    const sectionBounds = await section.boundingBox();
    expect(bounds.at(-1).right).toBeCloseTo(sectionBounds.x + sectionBounds.width, 0);
  }
  const differences = page.locator('#section-offerings').getByText(/^Key differentiators?$/i);
  const positions = await differences.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
  expect(new Set(positions).size).toBe(1);
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const offerings = page.locator('#section-offerings');
    await expectDifferentiatorsBelowDescriptions(offerings);
    const sectionBounds = await offerings.boundingBox();
    const readerBounds = await page.getByRole('article').boundingBox();
    expect(sectionBounds.width).toBeCloseTo(readerBounds.width, 0);
  }
  await page.goto('/landing#section-alliances');
  await expect(page.getByRole('heading', { name: 'Alliances', exact: true })).toBeInViewport();
});

test('public offerings page does not expose logo management', async ({ page }) => {
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: offeringsArticle() }));
  await page.route('**/api/v1/client-logos', route => route.fulfill({ json: [] }));
  await page.goto('/landing');
  await expect(page.getByRole('button', { name: /Manage logos/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add company' })).toHaveCount(0);
});

test('logo workspace opens one inline editor without OAuth credentials', async ({ page }) => {
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: offeringsArticle() }));
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] } }));
  await page.route('**/api/v1/client-logos', route => route.fulfill({ json: [] }));
  await page.goto('/?view=logos');
  await page.getByRole('button', { name: 'Add company' }).click();
  await expect(page.getByRole('heading', { name: 'Add company', exact: true })).toBeVisible();
  await expect(page.getByLabel('OAuth client ID')).toHaveCount(0);
});

test('logo dialog fits narrow screens without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/auth/session', route => route.fulfill({
    json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] },
  }));
  await page.route('**/api/v1/client-logos', route => route.fulfill({ json: [] }));
  await page.goto('/?view=logos');
  await page.getByRole('button', { name: 'Add company' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const overflow = await dialog.evaluate(node => ({
    scrollWidth: node.scrollWidth,
    clientWidth: node.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  await expect(dialog.getByRole('button', { name: 'Save company assets' })).toBeVisible();
});

test('logo workspace uses a compact card grid', async ({ page }) => {
  await page.route('**/api/v1/auth/session', route => route.fulfill({
    json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] },
  }));
  await page.route('**/api/v1/client-logos', route => route.fulfill({
    json: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Arcadis', website: 'https://www.arcadis.com', hasLogo: true }],
  }));
  await page.goto('/?view=logos');
  await expect(page.locator('.workspace-logo-list')).toHaveClass(/logo-card-view/);
});

test('workspace can remove a client logo record', async ({ page }) => {
  let deleted = false;
  await page.route('**/api/v1/auth/session', route => route.fulfill({
    json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] },
  }));
  await page.route('**/api/v1/client-logos', async route => {
    if (route.request().method() === 'DELETE') {
      deleted = true;
      await route.fulfill({ json: {} });
    } else {
      await route.fulfill({ json: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Arcadis', website: 'https://www.arcadis.com', hasLogo: true }] });
    }
  });
  await page.route('**/api/v1/client-logos/00000000-0000-4000-8000-000000000001', async route => {
    deleted = true;
    await route.fulfill({ json: {} });
  });
  await page.goto('/?view=logos');
  const companyName = page.getByText('Arcadis', { exact: true });
  await companyName.hover();
  await expect(companyName).toHaveAttribute('data-tooltip', 'Website: https://www.arcadis.com');
  await page.getByRole('button', { name: 'Remove Arcadis' }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('Arcadis removed.', { exact: true })).toBeVisible();
  expect(deleted).toBe(true);
});

test('returning from Google opens logo management', async ({ page }) => {
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: offeringsArticle() }));
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] } }));
  await page.route('**/api/v1/client-logos/connection/status', route => route.fulfill({ json: { connected: true, configured: true } }));
  await page.goto('/?view=logos');
  await page.getByRole('button', { name: 'Add company' }).click();
  await expect(page.getByRole('heading', { name: 'Add company', exact: true })).toBeVisible();
});

test('failed Google return stays visible and exposes a retry action', async ({ page }) => {
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: offeringsArticle() }));
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] } }));
  await page.route('**/api/v1/client-logos/connection/status', route => route.fulfill({ json: { connected: false, configured: true } }));
  await page.goto('/?view=logos&logoConnection=failed');
  await expect(page.getByRole('alert')).toContainText('Google Drive connection failed.');
  await expect(page.getByRole('button', { name: 'Connect again' })).toBeVisible();
  await expect(page).not.toHaveURL(/logoConnection=/);
});

test('client names and logo management support selecting a website candidate', async ({ page }) => {
  let clients = [{ id: 'company-1', name: 'Lockton', website: null, hasLogo: false }];
  let saved;
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: offeringsArticle() }));
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] } }));
  await page.route('**/api/v1/client-logos/connection/status', route => route.fulfill({ json: { connected: true, configured: true } }));
  await page.route('**/api/v1/client-logos/candidates', route => route.fulfill({ json: ['https://example.com/logo.png'] }));
  await page.route('**/api/v1/client-logos/preview?**', route => route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64') }));
  await page.route('**/api/v1/client-logos/company-1/image', route => route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64') }));
  await page.route('**/api/v1/client-logos', async route => {
    if (route.request().method() === 'POST') {
      saved = route.request().postDataJSON();
      clients = [{ id: 'company-1', name: saved.name, website: saved.website, hasLogo: true }];
      await route.fulfill({ json: clients[0] });
    } else await route.fulfill({ json: clients });
  });
  await page.goto('/?view=logos');
  await page.getByRole('button', { name: 'Add company' }).click();
  await page.getByLabel('Company name').fill('Lockton');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64');
  await page.getByRole('dialog').locator('input[type="file"]').nth(0).setInputFiles({ name: 'lockton.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Save company assets' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByText('Lockton', { exact: true })).toBeVisible();
  expect(saved).toMatchObject({ name: 'Lockton', imageBase64: expect.any(String) });
});

test('logo save stays disabled until a file or fetched asset is available', async ({ page }) => {
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: offeringsArticle() }));
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] } }));
  await page.route('**/api/v1/client-logos/connection/status', route => route.fulfill({ json: { connected: true, configured: true } }));
  await page.route('**/api/v1/client-logos', route => route.fulfill({ json: [] }));
  await page.goto('/?view=logos');
  await page.getByRole('button', { name: 'Add company' }).click();
  await page.getByLabel('Company name').fill('Example company');
  await expect(page.getByRole('button', { name: 'Save company assets' })).toBeDisabled();
});

test('fetched logo candidate enables saving', async ({ page }) => {
  let saved;
  await page.route('**/api/v1/drive/articles/offerings', route => route.fulfill({ json: offeringsArticle() }));
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: true, permissions: ['catalogue:read', 'connector:manage'] } }));
  await page.route('**/api/v1/client-logos/connection/status', route => route.fulfill({ json: { connected: true, configured: true } }));
  await page.route('**/api/v1/client-logos/candidates', route => route.fulfill({
    json: ['https://example.com/logo.png', 'https://example.com/favicon.ico'],
  }));
  await page.route('**/api/v1/client-logos/preview?**', route => route.fulfill({
    status: 200,
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64'),
  }));
  await page.route('**/api/v1/client-logos', async route => {
    if (route.request().method() === 'POST') {
      saved = route.request().postDataJSON();
      await route.fulfill({ json: { id: 'company-1', name: saved.name, website: saved.website, hasLogo: true } });
    } else {
      await route.fulfill({ json: [] });
    }
  });
  await page.goto('/?view=logos');
  await page.getByRole('button', { name: 'Add company' }).click();
  await page.getByLabel('Company name').fill('Arcadis');
  await page.getByLabel('Company website').fill('https://www.arcadis.com');
  await page.getByRole('button', { name: 'Fetch assets' }).click();
  await expect(page.getByRole('button', { name: 'Save company assets' })).toBeEnabled();
  await page.getByRole('button', { name: 'Save company assets' }).click();
  await expect(page.getByRole('heading', { name: 'Add company', exact: true })).not.toBeVisible();
  expect(saved).toMatchObject({
    name: 'Arcadis',
    website: 'https://www.arcadis.com',
    logoUrl: 'https://example.com/logo.png',
  });
});


test('older Drive articles display a single differentiator as a bullet', async ({ page }) => {
  const entry = {
    label: 'Reporting',
    text: 'Build dashboards that explain monthly movements, trace adjustments to their source and give reviewers a common view of each reporting period.',
    differentiator: 'Reconcile figures to source.',
  };
  const article = {
    title: 'Services',
    sections: [{ id: 'services', heading: 'Services', layout: 'columns', entries: [entry, { label: 'Planning', text: 'Plan the next reporting cycle.' }] }],
  };
  await page.route('**/api/v1/drive/articles/older-services', route => route.fulfill({ json: { article, sourceUrl } }));
  await page.goto('/articles/older-services');
  const bullets = page.locator('#section-services ul ul > li');
  await expect(bullets).toHaveText([entry.differentiator]);
  await expect(bullets.first()).not.toHaveCSS('list-style-type', 'none');
  await expectDifferentiatorsBelowDescriptions(page.locator('#section-services'));
});

test('an offerings bookmark scrolls to the research finding after loading and shows its sources', async ({ page }) => {
  const research = {
    heading: 'Handover research',
    body: 'The example handover record identifies two reviewers.',
    bullets: ['A second reviewer checks the final record.', 'The review date is recorded.'],
    sources: [
      { label: 'Example record', url: 'https://records.example.org/handover' },
      { label: 'Review guidance', url: 'https://guidance.example.org/review' },
    ],
  };
  const payload = offeringsArticle(undefined, JSON.stringify(research));
  const response = Promise.withResolvers();
  await page.route('**/api/v1/drive/articles/offerings', async route => {
    await response.promise;
    await route.fulfill({ json: payload });
  });
  await page.goto('/landing#section-restrictions', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('status')).toBeVisible();
  response.resolve();
  const section = page.locator('#section-restrictions');
  await expect(section.getByRole('heading', { name: research.heading })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(section.getByText(research.body, { exact: true })).toBeVisible();
  for (const finding of research.bullets) {
    await expect(section.getByRole('listitem').filter({ hasText: finding })).toBeVisible();
  }
  for (const source of research.sources) {
    await expect(section.getByRole('link', { name: source.label, exact: true })).toHaveAttribute('href', source.url);
  }
});

test('article presents concepts before the case and exposes supporting detail on demand', async ({ page }) => {
  await page.route(endpoint, route => route.fulfill({ json: { article, sourceUrl } }));
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(article.title);
  const concepts = page.locator('#toolkit');
  const scenario = page.locator('#scenario');
  expect((await concepts.boundingBox()).y).toBeLessThan((await scenario.boundingBox()).y);

  const example = concepts.getByText(article.modern_ai_toolkit[0].insurance_finance_example);
  await expect(example).toBeHidden();
  await concepts.locator('summary').press('Enter');
  await expect(example).toBeVisible();
  await concepts.locator('summary').click();
  await expect(example).toBeHidden();

  const nav = page.getByRole('navigation', { name: 'On this page' });
  const exampleLinks = nav.getByRole('listitem').filter({ has: page.locator('a[href$="#scenario"]') });
  const stepsLink = exampleLinks.getByRole('link', { name: 'Investigation steps' });
  await expect(stepsLink).toBeVisible();
  await stepsLink.click();
  await expect(page).toHaveURL(path + '#steps');
  await expect(page.locator('#steps').getByText(article.investigation_steps[0].action)).toBeVisible();
  const technicalDetail = page.locator('#steps').getByText(article.investigation_steps[0].technical_detail);
  await expect(technicalDetail).toBeHidden();
  await page.locator('#steps summary').click();
  await expect(technicalDetail).toBeVisible();
});

test('a bookmarked section opens when its Drive content arrives and follows browser history', async ({ page }) => {
  const response = Promise.withResolvers();
  await page.route(endpoint, async route => {
    await response.promise;
    await route.fulfill({ json: { article, sourceUrl } });
  });
  await page.goto(path + '#scenario', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('status')).toBeVisible();
  response.resolve();

  const nav = page.getByRole('navigation', { name: 'On this page' });
  const example = nav.locator('a[href$="#scenario"]');
  const concepts = nav.locator('a[href$="#toolkit"]');
  await expect(example).toHaveAttribute('aria-current', 'location');
  await expect(page.locator('#scenario').getByRole('heading').first()).toBeInViewport();
  await expect.poll(async () => (await page.locator('#scenario').boundingBox()).y).toBeLessThan(100);
  await concepts.click();
  await expect(concepts).toHaveAttribute('aria-current', 'location');
  await page.goBack();
  await expect(page).toHaveURL(path + '#scenario');
  await expect(example).toHaveAttribute('aria-current', 'location');
});

test('partial articles show contents links only for available sections', async ({ page }) => {
  const partial = {
    title: 'Brief note',
    sections: [{ id: 'terms', heading: 'Terms', entries: [{ label: 'Ledger', text: 'The accounting record.' }] }],
    evidence_paths: article.evidence_paths, pyramid_summary: article.pyramid_summary,
  };
  await page.route('**/api/v1/drive/articles/evidence-note', route => route.fulfill({ json: { article: partial, sourceUrl } }));
  await page.goto('/articles/evidence-note');
  const nav = page.getByRole('navigation', { name: 'On this page' });
  await expect(nav.getByRole('link')).toHaveText(['Terms', 'Evidence paths', 'Summary']);
  await expect(page.locator('#section-terms dt')).toHaveText('Ledger');
  await expect(page.locator('#section-terms dd')).toHaveText('The accounting record.');
  await expect(nav.getByRole('link', { name: 'Evidence paths' })).toHaveAttribute('href', '/articles/evidence-note#evidence');
  await expect(page.locator('#scenario, #toolkit, #investigation-map')).toHaveCount(0);
});

test('article builder adds management controls only under /studio', async ({ page }) => {
  const entries = [{ slug, title: article.title, editUrl: 'https://drive.google.com/file/d/test/edit' }];
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { signedIn: true, permissions: ['catalogue:read', 'catalogue:register'] } }));
  await page.route('**/api/v1/drive/articles/manage', route => route.fulfill({ json: entries }));
  await page.route('**/api/v1/drive/articles', route => route.fulfill({ json: entries.map(({ slug, title }) => ({ slug, title })) }));
  await page.route(endpoint, route => route.fulfill({ json: { article, sourceUrl } }));

  await page.goto('/articles');
  await expect(page.locator('.article-row a').first()).toHaveAttribute('href', path);
  await expect(page.locator('.article-edit, .article-add')).toHaveCount(0);

  await page.goto('/studio');
  await expect(page.locator('.article-edit')).toHaveAttribute('href', entries[0].editUrl);
  await expect(page.locator('.article-row a').first()).toHaveAttribute('href', '/studio' + path);

  await page.goto('/studio' + path);
  await expect(page.getByRole('link', { name: 'View public page' })).toHaveAttribute('href', path);
  await expect(page.getByRole('link', { name: 'Edit in Google Drive' })).toHaveAttribute('href', sourceUrl);
});
