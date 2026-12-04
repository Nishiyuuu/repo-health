import { describe, it, expect } from 'vitest';
import { cacheKey, MemoryCache } from '../src/github/cache.js';

describe('MemoryCache', () => {
  it('returns undefined for an unknown key', async () => {
    const cache = new MemoryCache();

    expect(await cache.get('GET https://api.github.com/x')).toBeUndefined();
  });

  it('returns what was stored', async () => {
    const cache = new MemoryCache();

    await cache.set('k', { etag: '"a"', body: { n: 1 } });

    expect(await cache.get('k')).toEqual({ etag: '"a"', body: { n: 1 } });
  });

  it('overwrites an older entry for the same key', async () => {
    const cache = new MemoryCache();

    await cache.set('k', { etag: '"a"', body: 1 });
    await cache.set('k', { etag: '"b"', body: 2 });

    expect(await cache.get('k')).toEqual({ etag: '"b"', body: 2 });
  });
});

describe('cacheKey', () => {
  it('contains the method and the url', () => {
    expect(cacheKey('https://api.github.com/users/octocat')).toBe(
      'GET https://api.github.com/users/octocat',
    );
  });
});
