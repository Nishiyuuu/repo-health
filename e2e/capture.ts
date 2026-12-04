import { chromium } from '@playwright/test';

// Takes the screenshots for the README. Start the stack first (npx tsx e2e/stack.ts), then run
// this with: npx tsx e2e/capture.ts
const APP = 'http://127.0.0.1:3100';
const OUT = 'docs/screenshots';

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH === undefined ? {} : { executablePath: process.env.CHROMIUM_PATH }),
});

async function shot(
  scheme: 'light' | 'dark',
  width: number,
  height: number,
  steps: (page: import('@playwright/test').Page) => Promise<void>,
  file: string,
  fullPage = false,
): Promise<void> {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();

  await steps(page);
  await page.screenshot({ path: `${OUT}/${file}`, fullPage });
  await context.close();
}

async function analyse(page: import('@playwright/test').Page): Promise<void> {
  await page.goto(APP);
  await page.getByLabel('GitHub username').fill('demo-user');
  await page.getByRole('button', { name: 'Check repositories' }).click();
  await page.getByRole('img', { name: /^Profile score/ }).waitFor({ timeout: 30_000 });
  await page.getByRole('table').waitFor();
}

await shot(
  'light',
  1280,
  760,
  async (page) => {
    await page.goto(APP);
    await page.getByText('README exists').waitFor();
  },
  'home.png',
);

await shot('light', 1280, 900, analyse, 'result.png');
await shot('dark', 1280, 900, analyse, 'result-dark.png');

await shot(
  'light',
  1280,
  900,
  async (page) => {
    await analyse(page);
    await page.getByRole('link', { name: 'demo-user/alpha' }).click();
    await page.getByRole('img', { name: /^Score/ }).waitFor();
  },
  'repository.png',
);

await shot('light', 390, 800, analyse, 'result-mobile.png');

await browser.close();
