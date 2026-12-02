import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBusinessAppFixture } from '../fixtures/business-app.mjs';
import { clientId, startProvider } from '../fixtures/identity-provider.mjs';
import { saveEvidence } from './evidence.mjs';

test.use({ ignoreHTTPSErrors: true });

test('PW-06 packaged Business app serves HTTPS and enforces Reader and Editor access', async ({ page }, testInfo) => {
  await verifyBusinessRelease(page, testInfo, false);
});

test('PW-08 packaged Business app works behind HTTPS ingress', async ({ page }, testInfo) => {
  await verifyBusinessRelease(page, testInfo, true);
});

async function verifyBusinessRelease(page, testInfo, ingress) {
  const app = await createBusinessAppFixture({ name: 'Business Notes', packaged: true, ingress });
  const evidencePrefix = ingress ? 'business-ingress' : 'business';
  let provider;
  try {
    provider = await startProvider({ callbackPath: '/api/auth/callback', tls: app.tls });
    const oidcEnv = {
      OIDC_ISSUER: provider.issuer, OIDC_CLIENT_ID: clientId,
      OIDC_CLIENT_SECRET: randomBytes(24).toString('hex'), OIDC_ROLES_CLAIM: 'roles',
    };
    await app.start(oidcEnv);
    if (ingress) {
      const direct = await fetch('http://127.0.0.1:' + app.port + '/api/health', { headers: { host: new URL(app.origin).host } });
      expect(direct.status).toBe(400);
    }
    await page.goto(app.origin);
    const signIn = page.getByRole('link', { name: 'Sign in' });
    const signOut = page.getByRole('button', { name: 'Sign out' });
    const editor = page.getByRole('textbox', { name: 'New note' });
    await expect(signIn).toBeVisible();
    expect((await page.request.get(app.origin + '/api/health')).status()).toBe(200);
    expect((await page.request.get(app.origin + '/api/notes')).status()).toBe(401);

    provider.setRole('no-role');
    await signIn.click();
    expect((await page.request.get(app.origin + '/api/notes')).status()).toBe(403);
    await expect(editor).toBeHidden();
    await signOut.click();
    await expect(signIn).toBeVisible();

    provider.setRole('business_reader');
    await signIn.click();
    await expect(page.getByText('Reader', { exact: true })).toBeVisible();
    await expect(page.getByText('No notes yet.')).toBeVisible();
    await expect(editor).toBeHidden();
    const cookies = await page.context().cookies(app.origin);
    expect(cookies).toEqual([expect.objectContaining({
      name: expect.stringMatching(/^__Host-lsb_session_/),
      path: '/', secure: true, httpOnly: true, sameSite: 'Lax',
    })]);
    expect((await page.request.post(app.origin + '/api/notes', {
      headers: { origin: app.origin }, data: { body: 'Reader cannot write' },
    })).status()).toBe(403);
    await saveEvidence(page, testInfo, evidencePrefix + '-reader');
    await signOut.click();
    await expect(signIn).toBeVisible();

    provider.setRole('business_editor');
    await signIn.click();
    await expect(page.getByText('Editor', { exact: true })).toBeVisible();
    await editor.fill('Synthetic Playwright verification note');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByText('Note saved.', { exact: true })).toBeVisible();
    await expect(page.getByText('Synthetic Playwright verification note', { exact: true })).toBeVisible();
    await saveEvidence(page, testInfo, evidencePrefix + '-editor');
    await app.stop();
    app.migrate();
    await app.start(oidcEnv);
    await page.reload();
    await expect(page.getByText('Editor', { exact: true })).toBeVisible();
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
}
