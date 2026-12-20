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
