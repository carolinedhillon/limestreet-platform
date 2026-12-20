import { test, expect } from '@playwright/test';

test('private proposals support deep links and sign-in on narrow screens', async ({ page }) => {
  const item = { client: 'sample', name: 'Sample client', slug: 'fdp', title: 'Finance Data Platform' };
  let signedIn = true;
  await page.route('**/api/v1/proposals**', route => {
    if (!signedIn) return route.fulfill({ status: 401 });
    const detail = route.request().url().endsWith('/fdp');
    return route.fulfill({ json: { proposals: [item], preview: true,
      content: detail ? { summary: 'Example summary', sections: [] } : undefined } });
  });
  await page.goto('/proposals');
  await page.getByText(item.name).click();
  await expect(page.getByRole('heading', { name: item.name })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByText(item.title).click();
  await expect(page.getByText('Example summary')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  signedIn = false;
  await page.reload();
  await expect(page.getByText('Sign in')).toHaveAttribute('href', '/api/v1/auth/login?returnTo=%2Fproposals%2Fsample%2Ffdp');
});

test('discussion papers render structured sections and navigation responsively', async ({ page }) => {
  const item = { client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' };
  await page.route('**/api/v1/proposals**', route => route.fulfill({ json: {
    proposals: [item], preview: true,
    content: {
      format: 'discussion', title: 'A sample discussion', subtitle: 'A working paper', summary: 'A synthetic example.',
      sections: [
        { title: 'Framework', body: 'An example framework.', layout: 'framework', banner: 'Leadership',
          groups: [{ title: 'First area', items: ['One', 'Two'] }, { title: 'Second area', items: ['Three'] }],
          footer: 'Shared outcome', decision: 'Agree the scope.' },
        { title: 'Investment', body: 'For discussion.', layout: 'metrics',
          groups: [{ title: 'Example amount', items: ['Indicative investment'] }] },
      ],
    },
  } }));
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/proposals/sample/review');
  await expect(page.getByRole('heading', { name: 'A sample discussion' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Discussion paper contents' }).getByRole('link', { name: /Framework/ })).toHaveAttribute('href', '#discussion-1');
  await expect(page.getByText('Shared outcome')).toBeVisible();
  await expect(page.getByText('Agree the scope.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('an administrator selects and confirms a draft before publishing', async ({ page }) => {
  const item = { client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' };
  let published;
  await page.route('**/api/v1/proposals/sample/review**', async route => {
    if (route.request().method() === 'POST') {
      published = route.request().postDataJSON();
      return route.fulfill({ json: { published: true } });
    }
    return route.fulfill({ json: { proposals: [item], preview: false, canPublish: true,
      contentVersion: '"version-one"', content: { summary: 'Published version', sections: [] } } });
  });
  await page.goto('/proposals/sample/review');
  await expect(page.getByText('Published version')).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Publishing replaces the current version', { exact: false })).toBeVisible();
  const file = page.getByLabel('Proposal JSON file');
  await file.setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(page.getByRole('alert')).toHaveText('The selected file is not valid JSON.');
  await file.setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from('{"summary":"Draft","sections":[]}') });
  expect(published).toBeUndefined();
  await page.getByRole('button', { name: 'Publish to assigned readers' }).click();
  await expect(page.getByRole('status')).toContainText('Proposal published');
  expect(published).toEqual({ content: { summary: 'Draft', sections: [] }, version: '"version-one"' });
});

test('an unpublished proposal offers the administrator a first publish', async ({ page }) => {
  await page.route('**/api/v1/proposals/sample/review', route => route.fulfill({ json: {
    proposals: [{ client: 'sample', name: 'Sample client', slug: 'review', title: 'Sample review' }],
    preview: false, canPublish: true, contentVersion: null,
  } }));
  await page.goto('/proposals/sample/review');
  await expect(page.getByText('No proposal has been published yet.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeEnabled();
});
