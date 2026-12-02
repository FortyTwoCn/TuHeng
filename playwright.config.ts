import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  expect: { timeout: 15000 },
  timeout: 90000,
  use: {
    actionTimeout: 15000,
    baseURL: process.env.TEST_APP_ORIGIN ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
        : {}),
      args: ['--no-sandbox'],
    },
  },
  webServer: {
    command: process.env.TEST_PRODUCTION_BUILD === '1' ? 'npm start' : 'npm run dev',
    url: `${process.env.TEST_APP_ORIGIN ?? 'http://localhost:3000'}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
  reporter: [['list'], ['html', { open: 'never' }]],
});
