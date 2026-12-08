import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  workers: 2,
  reporter: [['line']],
  outputDir: '../../design/screens/shell-v2/e2e/test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3081',
    headless: true,
    viewport: { width: 1440, height: 900 },
    ...devices['Desktop Chrome'],
  },
  projects: [{ name: 'chromium', use: { viewport: { width: 1440, height: 900 } } }],
});
