import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/api/app.js';
import { GitHubClient } from '../src/github/client.js';
import { InvalidLoginError } from '../src/github/errors.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

const TOKEN = 'ghp_TOP_SECRET_TOKEN_0123456789';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function everythingAbout(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;

  // The error, and every error that it was caused by.
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    parts.push(current.message, String(current.stack), JSON.stringify(current));
    current = current.cause;
  }

  return parts.join('\n');
}

describe('the server token', () => {
  const failures: [string, () => Response][] = [
    [
      '401 bad credentials',
      () => HttpResponse.json({ message: `Bad credentials ${TOKEN}` }, { status: 401 }),
    ],
    ['403 without limit headers', () => HttpResponse.json({ message: TOKEN }, { status: 403 })],
    ['404', () => HttpResponse.json({ message: `Not Found ${TOKEN}` }, { status: 404 })],
    ['500', () => HttpResponse.json({ message: `Server Error ${TOKEN}` }, { status: 500 })],
    ['not JSON', () => new HttpResponse(`<html>${TOKEN}</html>`, { status: 200 })],
    ['network failure', () => HttpResponse.error()],
  ];

  it.each(failures)(
    'does not appear in the errors of the client after a %s',
    async (_name, answer) => {
      server.use(http.get('https://api.github.com/users/octocat', answer));

      const client = new GitHubClient({ token: TOKEN, retries: 0 });
      const error = await client.getUser('octocat').catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(Error);
      expect(everythingAbout(error)).not.toContain(TOKEN);
    },
  );

  it('is sent only to api.github.com', async () => {
    const seen: string[] = [];

    server.use(
      http.get('https://api.github.com/users/octocat', ({ request }) => {
        seen.push(`${new URL(request.url).host} ${request.headers.get('authorization')}`);

        return HttpResponse.json({ login: 'octocat', id: 1 });
      }),
    );

    await new GitHubClient({ token: TOKEN }).getUser('octocat');

    expect(seen).toEqual([`api.github.com Bearer ${TOKEN}`]);
  });
});

describe.skipIf(databaseUrl === undefined)('what the API shows to the outside', () => {
  let testDb: TestDb;
  let app: FastifyInstance;
  const logged: string[] = [];

  beforeAll(async () => {
    testDb = await createTestDb();
    app = await buildApp({
      db: testDb.db,
      github: new GitHubClient({ token: TOKEN, retries: 0 }),
      config: { frontendOrigin: 'http://localhost:5173', trustProxy: false, cacheTtlHours: 6 },
      analysesPerHour: 1000,
    });
    for (const method of ['log', 'error', 'warn', 'info'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      });
    }
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
    await testDb.drop();
  });

  function start(login: string) {
    return app.inject({
      method: 'POST',
      url: '/api/analyses',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ login }),
    });
  }

  it.each([401, 403, 500, 502])(
    'shows neither the token nor the GitHub message after a %s',
    async (status) => {
      server.use(
        http.get('https://api.github.com/users/octocat', () =>
          HttpResponse.json({ message: `internal detail ${TOKEN}` }, { status }),
        ),
      );

      const response = await start('octocat');

      expect(response.statusCode).toBe(503);
      expect(response.body).not.toContain(TOKEN);
      expect(response.body).not.toContain('internal detail');
      expect(response.headers).not.toHaveProperty('authorization');
      expect(logged.join('\n')).not.toContain(TOKEN);
    },
  );

  it.each([
    '../etc/passwd',
    '..',
    'a/b',
    'a?x=1',
    'a#frag',
    '%2e%2e',
    'a b',
    '-leading',
    'x'.repeat(40),
    'ünïcode',
    'octocat\n',
    'octocat\u0000',
  ])('refuses the login %j before anything is sent to GitHub', async (login) => {
    // An unhandled request would fail the test, because the mock server reports it as an error.
    const response = await start(login);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('INVALID_LOGIN');
  });

  it('does not show the stack or database details when something breaks inside', async () => {
    const broken = await buildApp({
      db: {
        query: async () => {
          throw new Error('password authentication failed for user "repohealth" at 10.1.2.3');
        },
      } as never,
      github: new GitHubClient({ token: TOKEN }),
      config: { frontendOrigin: 'http://localhost:5173', trustProxy: false, cacheTtlHours: 6 },
    });
    const response = await broken.inject({
      method: 'GET',
      url: '/api/analyses/11111111-1111-4111-8111-111111111111',
    });
    await broken.close();

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' },
    });
    expect(response.body).not.toMatch(/password|repohealth|10\.1\.2\.3|at .*\.ts/);
  });

  it('keeps the library name and version out of the headers', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.headers).not.toHaveProperty('x-powered-by');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  });
});

describe('login validation in the client', () => {
  it.each(['../users', 'a/b', 'a?b', ''])('refuses %j without any request', async (login) => {
    await expect(new GitHubClient().listRepos(login)).rejects.toBeInstanceOf(InvalidLoginError);
  });
});
