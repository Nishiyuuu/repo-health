import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, getMethodology, getSummary, startAnalysis } from '../src/api.js';

function respond(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startAnalysis', () => {
  it('posts the login and returns the validated answer', async () => {
    const fetchFn = vi.fn(async () =>
      respond(202, { id: 'a1', login: 'octocat', status: 'queued', reuse: 'none' }),
    );
    vi.stubGlobal('fetch', fetchFn);

    const result = await startAnalysis('octocat', { includeForks: true });

    expect(result).toEqual({ id: 'a1', login: 'octocat', status: 'queued', reuse: 'none' });
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/analyses',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ login: 'octocat', includeForks: true }),
      }),
    );
  });

  it('turns an error body into an ApiError with its code', async () => {
    vi.stubGlobal('fetch', async () =>
      respond(429, {
        error: {
          code: 'RATE_LIMITED',
          message: 'Wait a few minutes.',
          details: { retryAfter: 60 },
        },
      }),
    );

    const error = await startAnalysis('octocat').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Wait a few minutes.',
      details: { retryAfter: 60 },
    });
  });
});

describe('call', () => {
  it('reports a network failure as NETWORK', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(getSummary('a1')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('does not trust an answer that does not match the schema', async () => {
    vi.stubGlobal('fetch', async () => respond(200, { version: 'v1' }));

    await expect(getMethodology()).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });

  it('survives an error page that is not JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502 }));

    await expect(getSummary('a1')).rejects.toMatchObject({ status: 502, code: 'UNKNOWN' });
  });

  it('encodes the id in the path', async () => {
    const fetchFn = vi.fn(async () =>
      respond(404, { error: { code: 'NOT_FOUND', message: 'No' } }),
    );
    vi.stubGlobal('fetch', fetchFn);

    await getSummary('a/b').catch(() => undefined);

    expect(fetchFn).toHaveBeenCalledWith('/api/analyses/a%2Fb', undefined);
  });
});
