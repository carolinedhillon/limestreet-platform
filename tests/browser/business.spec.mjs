import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBusinessAppFixture } from '../fixtures/business-app.mjs';
import { clientId, startProvider } from '../fixtures/identity-provider.mjs';
import { saveEvidence } from './evidence.mjs';

test('PW-06 Business sign-in shows Reader and Editor controls and keeps a saved note', async ({ page }, testInfo) => {
  const app = await createBusinessAppFixture({ name: 'Business Notes' });
  let provider;
  try {
    provider = await startProvider({ callbackPath: '/api/auth/callback' });
    await app.start({
      AUTH_MODE: 'oidc', OIDC_ISSUER: provider.issuer, OIDC_CLIENT_ID: clientId,
      OIDC_CLIENT_SECRET: randomBytes(24).toString('hex'), OIDC_ROLES_CLAIM: 'roles',
    });
    await page.goto(app.origin);
    const signIn = page.getByRole('link', { name: 'Sign in' });
    const signOut = page.getByRole('button', { name: 'Sign out' });
    const editor = page.getByRole('textbox', { name: 'New note' });
    await expect(signIn).toBeVisible();
    expect((await page.request.get(app.origin + '/api/notes')).status()).toBe(401);

    provider.setRole('business_reader');
    await signIn.click();
    await expect(page.getByText('Reader', { exact: true })).toBeVisible();
    await expect(page.getByText('No notes yet.')).toBeVisible();
    await expect(editor).toBeHidden();
    await saveEvidence(page, testInfo, 'business-reader');
    await signOut.click();
    await expect(signIn).toBeVisible();

    provider.setRole('business_editor');
    await signIn.click();
    await expect(page.getByText('Editor', { exact: true })).toBeVisible();
    await editor.fill('Synthetic Playwright verification note');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByText('Note saved.', { exact: true })).toBeVisible();
    await expect(page.getByText('Synthetic Playwright verification note', { exact: true })).toBeVisible();
    await saveEvidence(page, testInfo, 'business-editor');
    await page.reload();
    await expect(page.getByText('Synthetic Playwright verification note', { exact: true })).toBeVisible();
    await signOut.click();
    await expect(signIn).toBeVisible();
    await expect(page.getByText('Synthetic Playwright verification note')).toBeHidden();
  } finally {
    try {
      await app.close();
    } finally {
      await provider?.close();
    }
  }
});
