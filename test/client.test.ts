import { describe, it, expect } from 'vitest';
import { GitHubClient } from '../src/github/client.js';
import { GitHubError, RateLimitError } from '../src/github/errors.js';
import { RateLimitGuard } from '../src/github/guard.js';

const URL_OK = 'https://api.github.com/users/octocat';
const NOW = new Date('2026-12-04T11:00:00Z').getTime();
const RESET_SECONDS = Math.floor(new Date('2026-12-04T12:00:00Z').getTime() / 1000);

function rateLimitHeaders(remaining: number): Record<string, string> {
  return {
    'x-ratelimit-limit': '5000',
    'x-ratelimit-remaining': String(remaining),
    'x-ratelimit-reset': String(RESET_SECONDS),
  };
}

function makeClient(responses: Response[]) {
  let calls = 0;

  const fetchFn: typeof fetch = async () => {
    const response = responses[calls];
    calls += 1;

    if (response === undefined) {
      throw new Error('no more fake responses');
    }

    return response;
  };

  const guard = new RateLimitGuard({ threshold: 50, now: () => NOW });
  const client = new GitHubClient({ fetchFn, guard, retries: 0 });

  return { client, callCount: () => calls };
}

function ok(headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ login: 'octocat' }), { status: 200, headers });
}

describe('GitHubClient.get', () => {
  it('returns the response body', async () => {
    const { client } = makeClient([ok()]);

    const result = await client.get(URL_OK);

    expect(result.body).toEqual({ login: 'octocat' });
  });

  it('refuses hosts other than api.github.com without calling fetch', async () => {
    const { client, callCount } = makeClient([ok()]);

    await expect(client.get('https://evil.example/users/octocat')).rejects.toBeInstanceOf(
      GitHubError,
    );
    expect(callCount()).toBe(0);
  });

  it('stops calling GitHub once the remaining budget is below the threshold', async () => {
    const { client, callCount } = makeClient([ok(rateLimitHeaders(10)), ok()]);

    await client.get(URL_OK);

    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);
    expect(callCount()).toBe(1);
  });

  it('keeps going while the budget is fine', async () => {
    const { client, callCount } = makeClient([ok(rateLimitHeaders(4000)), ok()]);

    await client.get(URL_OK);
    await client.get(URL_OK);

    expect(callCount()).toBe(2);
  });

  it('remembers a rate limit answer and does not call GitHub again', async () => {
    const limited = new Response('{}', {
      status: 403,
      headers: rateLimitHeaders(0),
    });
    const { client, callCount } = makeClient([limited, ok()]);

    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);
    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);
    expect(callCount()).toBe(1);
  });
});
