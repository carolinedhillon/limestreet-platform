import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './suites',
  outputDir: '../dist/suite-artifacts',
  workers: 1,
  forbidOnly: true,
  reporter: [['list'], ['./suite-reporter.mjs']],
  use: { browserName: 'chromium', viewport: { width: 1100, height: 720 } },
});
