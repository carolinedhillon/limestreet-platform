export async function saveEvidence(page, testInfo, name) {
  const path = testInfo.outputPath(name + '.png');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path, animations: 'disabled' });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}
