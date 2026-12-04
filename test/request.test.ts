import { describe, it, expect } from 'vitest';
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
