import { defineConfig } from '@playwright/test';
import { loadEnvFile } from 'node:process';

try {
  loadEnvFile();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const hub = 'http://127.0.0.1:4210';

export default defineConfig({
  testDir: './tests/browser',
  outputDir: 'dist/playwright-results',
  reporter: [['list'], ['html', { outputFolder: 'dist/playwright-report', open: 'never' }]],
  use: {
    baseURL: hub,
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Europe/London',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev -w @limestreet/hub -- --port 4210',
    url: hub,
    reuseExistingServer: false,
  },
});
