import { describe, it, expect } from 'vitest';
import {
  GitHubApiError,
  NetworkError,
  NotFoundError,
  RateLimitError,
} from '../src/github/errors.js';
import { MemoryCache } from '../src/github/cache.js';
import { request } from '../src/github/request.js';

const URL_OK = 'https://api.github.com/users/octocat';

type Call = { url: string; init: RequestInit | undefined };

function makeFakeFetch(response: () => Response = () => jsonResponse({ login: 'octocat' })) {
  const calls: Call[] = [];

  const fakeFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return response();
  };

  return { fakeFetch, calls };
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

const noSleep = async () => {};

function sentHeaders(call: Call | undefined): Headers {
  return new Headers(call?.init?.headers);
}

describe('request', () => {
  it('returns the parsed body and the response headers', async () => {
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse({ login: 'octocat' }, { headers: { etag: '"abc"' } }),
    );

    const result = await request(URL_OK, { fetchFn: fakeFetch });

    expect(result.body).toEqual({ login: 'octocat' });
    expect(result.headers.get('etag')).toBe('"abc"');
  });

  it('calls the given url', async () => {
    const { fakeFetch, calls } = makeFakeFetch();

    await request(URL_OK, { fetchFn: fakeFetch });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(URL_OK);
  });

  it('sends the Accept header', async () => {
    const { fakeFetch, calls } = makeFakeFetch();

    await request(URL_OK, { fetchFn: fakeFetch });

    expect(sentHeaders(calls[0]).get('accept')).toBe('application/vnd.github+json');
  });

  it('sends the API version and a User-Agent', async () => {
    const { fakeFetch, calls } = makeFakeFetch();

    await request(URL_OK, { fetchFn: fakeFetch });

    expect(sentHeaders(calls[0]).get('x-github-api-version')).toBe('2022-11-28');
    expect(sentHeaders(calls[0]).get('user-agent')).toBe('repo-health');
  });

  it('sends the token as a bearer header', async () => {
    const { fakeFetch, calls } = makeFakeFetch();

    await request(URL_OK, { token: 'abc', fetchFn: fakeFetch });

    expect(sentHeaders(calls[0]).get('authorization')).toBe('Bearer abc');
  });

  it('sends no Authorization header without a token', async () => {
    const { fakeFetch, calls } = makeFakeFetch();

    await request(URL_OK, { fetchFn: fakeFetch });

    expect(sentHeaders(calls[0]).get('authorization')).toBeNull();
  });
});

describe('request errors', () => {
  it('throws NotFoundError on 404', async () => {
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse({ message: 'Not Found' }, { status: 404 }),
    );

    const promise = request(URL_OK, { fetchFn: fakeFetch });

    await expect(promise).rejects.toBeInstanceOf(NotFoundError);
    await expect(promise).rejects.toMatchObject({ resource: '/users/octocat' });
  });

  it('throws RateLimitError when the primary limit is used up', async () => {
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse(
        { message: 'API rate limit exceeded' },
        {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' },
        },
      ),
    );

    const promise = request(URL_OK, { fetchFn: fakeFetch });

    await expect(promise).rejects.toBeInstanceOf(RateLimitError);
    await expect(promise).rejects.toMatchObject({ resetAt: new Date(1800000000 * 1000) });
  });

  it('throws RateLimitError on 429 and uses retry-after', async () => {
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse({ message: 'slow down' }, { status: 429, headers: { 'retry-after': '60' } }),
    );

    const promise = request(URL_OK, { fetchFn: fakeFetch, now: () => 1_000_000_000_000 });

    await expect(promise).rejects.toMatchObject({ resetAt: new Date(1_000_000_060_000) });
  });

  it('treats a plain 403 as an API error', async () => {
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse(
        { message: 'Forbidden' },
        {
          status: 403,
          headers: { 'x-ratelimit-remaining': '4000', 'x-ratelimit-reset': '1800000000' },
        },
      ),
    );

    const promise = request(URL_OK, { fetchFn: fakeFetch });

    await expect(promise).rejects.toBeInstanceOf(GitHubApiError);
    await expect(promise).rejects.toMatchObject({ status: 403 });
  });

  it('throws GitHubApiError with the message from the body on 500', async () => {
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse({ message: 'Server Error' }, { status: 500 }),
    );

    const promise = request(URL_OK, { fetchFn: fakeFetch, sleep: noSleep });

    await expect(promise).rejects.toBeInstanceOf(GitHubApiError);
    await expect(promise).rejects.toThrow('Server Error');
  });

  it('survives an error body that is not JSON', async () => {
    const { fakeFetch } = makeFakeFetch(
      () => new Response('<html>bad gateway</html>', { status: 502 }),
    );

    await expect(request(URL_OK, { fetchFn: fakeFetch, sleep: noSleep })).rejects.toMatchObject({
      status: 502,
    });
  });
});

describe('request network failures', () => {
  it('wraps a failed fetch in NetworkError', async () => {
    const fakeFetch: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };

    await expect(request(URL_OK, { fetchFn: fakeFetch, sleep: noSleep })).rejects.toBeInstanceOf(
      NetworkError,
    );
  });

  it('passes an abort signal to fetch', async () => {
    const { fakeFetch, calls } = makeFakeFetch();

    await request(URL_OK, { fetchFn: fakeFetch, timeoutMs: 5000 });

    expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('aborts a request that takes longer than the timeout', async () => {
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });

    await expect(
      request(URL_OK, { fetchFn: hangingFetch, timeoutMs: 20, sleep: noSleep }),
    ).rejects.toBeInstanceOf(NetworkError);
  });

  it('throws GitHubApiError when a 200 response is not JSON', async () => {
    const { fakeFetch } = makeFakeFetch(() => new Response('oops', { status: 200 }));

    await expect(request(URL_OK, { fetchFn: fakeFetch })).rejects.toBeInstanceOf(GitHubApiError);
  });
});

describe('request retries', () => {
  function flakyFetch(failures: number) {
    let calls = 0;

    const fakeFetch: typeof fetch = async () => {
      calls += 1;

      if (calls <= failures) {
        throw new TypeError('fetch failed');
      }

      return jsonResponse({ login: 'octocat' });
    };

    return { fakeFetch, callCount: () => calls };
  }

  it('retries a network failure with growing delays', async () => {
    const { fakeFetch, callCount } = flakyFetch(2);
    const delays: number[] = [];

    const result = await request(URL_OK, {
      fetchFn: fakeFetch,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    expect(result.body).toEqual({ login: 'octocat' });
    expect(callCount()).toBe(3);
    expect(delays).toEqual([500, 1000]);
  });

  it('gives up after the retry limit', async () => {
    const { fakeFetch, callCount } = flakyFetch(10);

    await expect(
      request(URL_OK, { fetchFn: fakeFetch, retries: 1, sleep: noSleep }),
    ).rejects.toBeInstanceOf(NetworkError);
    expect(callCount()).toBe(2);
  });

  it('retries a 5xx response', async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({ message: 'down' }, { status: 503 }) : jsonResponse({});
    };

    await request(URL_OK, { fetchFn: fakeFetch, sleep: noSleep });

    expect(calls).toBe(2);
  });

  it.each([
    { name: '404', response: () => jsonResponse({ message: 'Not Found' }, { status: 404 }) },
    { name: '401', response: () => jsonResponse({ message: 'Bad credentials' }, { status: 401 }) },
    {
      name: 'rate limit',
      response: () => jsonResponse({}, { status: 429, headers: { 'retry-after': '30' } }),
    },
  ])('does not retry $name', async ({ response }) => {
    const { fakeFetch, calls } = makeFakeFetch(response);

    await expect(request(URL_OK, { fetchFn: fakeFetch, sleep: noSleep })).rejects.toBeInstanceOf(
      Error,
    );
    expect(calls).toHaveLength(1);
  });
});

describe('request with a cache', () => {
  const ETAG = '"v1"';

  it('stores a response that has an ETag', async () => {
    const cache = new MemoryCache();
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse({ login: 'octocat' }, { headers: { etag: ETAG } }),
    );

    const result = await request(URL_OK, { fetchFn: fakeFetch, cache });

    expect(result.fromCache).toBe(false);
    expect(await cache.get(`GET ${URL_OK}`)).toEqual({ etag: ETAG, body: { login: 'octocat' } });
  });

  it('does not store a response without an ETag', async () => {
    const cache = new MemoryCache();
    const { fakeFetch } = makeFakeFetch();

    await request(URL_OK, { fetchFn: fakeFetch, cache });

    expect(await cache.get(`GET ${URL_OK}`)).toBeUndefined();
  });

  it('sends no If-None-Match on the first request', async () => {
    const { fakeFetch, calls } = makeFakeFetch();

    await request(URL_OK, { fetchFn: fakeFetch, cache: new MemoryCache() });

    expect(sentHeaders(calls[0]).get('if-none-match')).toBeNull();
  });

  it('sends If-None-Match and returns the cached body on 304', async () => {
    const cache = new MemoryCache();
    await cache.set(`GET ${URL_OK}`, { etag: ETAG, body: { login: 'cached' } });
    const { fakeFetch, calls } = makeFakeFetch(
      () => new Response(null, { status: 304, headers: { 'x-ratelimit-remaining': '4999' } }),
    );

    const result = await request(URL_OK, { fetchFn: fakeFetch, cache });

    expect(sentHeaders(calls[0]).get('if-none-match')).toBe(ETAG);
    expect(result.body).toEqual({ login: 'cached' });
    expect(result.fromCache).toBe(true);
    expect(result.headers.get('x-ratelimit-remaining')).toBe('4999');
  });

  it('replaces the cached entry when the resource changed', async () => {
    const cache = new MemoryCache();
    await cache.set(`GET ${URL_OK}`, { etag: ETAG, body: { login: 'old' } });
    const { fakeFetch } = makeFakeFetch(() =>
      jsonResponse({ login: 'new' }, { headers: { etag: '"v2"' } }),
    );

    const result = await request(URL_OK, { fetchFn: fakeFetch, cache });

    expect(result.body).toEqual({ login: 'new' });
    expect((await cache.get(`GET ${URL_OK}`))?.etag).toBe('"v2"');
  });

  it('fails on 304 when nothing is cached', async () => {
    const { fakeFetch } = makeFakeFetch(() => new Response(null, { status: 304 }));

    await expect(request(URL_OK, { fetchFn: fakeFetch })).rejects.toBeInstanceOf(GitHubApiError);
  });
});
