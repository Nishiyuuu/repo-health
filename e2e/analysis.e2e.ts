import { expect, test } from '@playwright/test';

const FAKE_GITHUB = 'http://127.0.0.1:4010';

test.describe('Checking an account', () => {
  test('runs an analysis from the login to a repository page', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'How healthy are your GitHub repositories?' }),
    ).toBeVisible();

    await page.getByLabel('GitHub username').fill('https://github.com/demo-user');
    await page.getByRole('button', { name: 'Check repositories' }).click();

    // The analysis runs in the background: progress first, then the result.
    await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('status')).toContainText('Checking repositories');

    // The heading is there from the start, the score only once the analysis is done.
    const score = page.getByRole('img', { name: /^Profile score \d+ out of 100$/ });

    await expect(score).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'demo-user' })).toBeVisible();

    const categories = page.getByRole('list', { name: 'Score by category' });

    await expect(categories.getByText('Documentation')).toBeVisible();
    await expect(categories.getByText('Tests')).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Repositories', exact: true })).toBeVisible();

    const table = page.getByRole('table');

    await expect(table.getByRole('link', { name: 'demo-user/alpha' })).toBeVisible();
    await expect(table.getByRole('link', { name: 'demo-user/beta' })).toBeVisible();
    // The fork is not scored, and the page says so instead of hiding it.
    await expect(table.getByRole('link', { name: 'demo-user/borrowed' })).toHaveCount(0);

    await table.getByRole('link', { name: 'demo-user/alpha' }).click();

    await expect(page.getByRole('heading', { name: 'demo-user/alpha' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Score \d+ out of 100$/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Documentation' })).toContainText(
      'Found README.md',
    );
    await expect(page.getByRole('region', { name: 'CI' })).toBeVisible();

    await page.getByRole('link', { name: 'Back to the results' }).click();
    await expect(page.getByRole('heading', { name: 'demo-user' })).toBeVisible();
  });

  test('ranks the repository with tests and CI above the bare one', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('GitHub username').fill('demo-user');
    await page.getByRole('button', { name: 'Check repositories' }).click();
    await expect(page.getByRole('heading', { name: 'Repositories', exact: true })).toBeVisible({
      timeout: 30_000,
    });

    const links = page.getByRole('table').getByRole('link');

    await expect(links).toHaveCount(2);

    const names = await links.evaluateAll((links) => links.map((link) => link.textContent));

    expect(names).toEqual(['demo-user/alpha', 'demo-user/beta']);
  });

  test('says when GitHub has no such user', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('GitHub username').fill('nobody-here');
    await page.getByRole('button', { name: 'Check repositories' }).click();

    await expect(page.getByRole('alert')).toContainText(/not found|no such/i);
    await expect(page).toHaveURL('/');
  });

  test('rejects text that cannot be a username before asking the server', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('GitHub username').fill('not a login!');
    await page.getByRole('button', { name: 'Check repositories' }).click();

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL('/');
  });
});

test.describe('Pages around the analysis', () => {
  test('explains the method and shows the rules', async ({ page }) => {
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'How it scores' })
      .click();

    await expect(page).toHaveURL('/methodology');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('README exists')).toBeVisible();
  });

  test('opens a deep link directly and shows a page for unknown addresses', async ({ page }) => {
    await page.goto('/methodology');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.goto('/there-is-nothing-here');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

    await page.goto('/a/00000000-0000-4000-8000-000000000000');
    await expect(page.getByRole('heading', { name: 'Analysis not found' })).toBeVisible();
  });

  test('sends the headers that protect the page', async ({ request }) => {
    const response = await request.get('/');
    const policy = response.headers()['content-security-policy'] ?? '';

    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
  });
});

test.describe('Deleting the data of an account', () => {
  test('needs proof of ownership, then removes everything', async ({ page, request }) => {
    // An analysis has to exist first.
    await page.goto('/');
    await page.getByLabel('GitHub username').fill('demo-user');
    await page.getByRole('button', { name: 'Check repositories' }).click();
    await expect(page.getByRole('heading', { name: 'Repositories', exact: true })).toBeVisible({
      timeout: 30_000,
    });

    await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);

    const resultUrl = page.url();

    await page.goto('/privacy');
    await page.getByLabel('GitHub username').fill('demo-user');
    await page.getByRole('button', { name: 'Get a deletion code' }).click();

    const repoName = (await page.locator('.code-name').textContent()) ?? '';

    expect(repoName).toMatch(/^repo-health-delete-[0-9a-f]{32}$/);

    // Without the repository on GitHub the request is refused.
    await page.getByRole('button', { name: 'Delete the data of demo-user' }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    // The owner creates the repository, which the fake GitHub is told about directly.
    const created = await request.post(`${FAKE_GITHUB}/__control/repos/${repoName}`);

    expect(created.status()).toBe(204);

    await page.getByRole('button', { name: 'Delete the data of demo-user' }).click();
    await expect(page.getByRole('status')).toContainText('was deleted');

    // The API no longer knows the analysis, and the page says so.
    const analysisId = resultUrl.split('/').pop() ?? '';
    const gone = await request.get(`/api/analyses/${analysisId}`);

    expect(gone.status(), await gone.text()).toBe(404);

    const answers: string[] = [];

    page.on('response', (response) => {
      if (response.url().includes('/api/')) {
        answers.push(`${response.status()} ${response.url()}`);
      }
    });

    await page.goto(resultUrl);

    try {
      await expect(page.getByRole('heading', { name: 'Analysis not found' })).toBeVisible();
    } catch (error) {
      const shown = await page.locator('main').innerText();

      throw new Error(`The page showed: ${shown}\nAPI answers: ${answers.join(', ')}`, {
        cause: error,
      });
    }
  });
});
