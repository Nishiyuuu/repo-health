import { defineConfig } from '@playwright/test';

const APP = 'http://127.0.0.1:3100';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  // One database and one worker are shared, so the tests run one after another.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI === undefined ? 0 : 1,
  reporter: process.env.CI === undefined ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: APP,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      // Lets a machine without a downloaded browser use one that is already installed.
      ...(process.env.CHROMIUM_PATH === undefined
        ? {}
        : { executablePath: process.env.CHROMIUM_PATH }),
    },
  },
  webServer: {
    command: 'npx tsx e2e/stack.ts',
    url: `${APP}/health`,
    reuseExistingServer: false,
    timeout: 90_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
