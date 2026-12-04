import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgHttpCache } from '../src/db/pg-cache.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

describe.skipIf(databaseUrl === undefined)('PgHttpCache', () => {
  let testDb: TestDb;
  let cache: PgHttpCache;

  beforeAll(async () => {
    testDb = await createTestDb();
    cache = new PgHttpCache(testDb.db);
  });

  afterAll(async () => {
    await testDb.drop();
  });

  it('returns undefined for an unknown key', async () => {
    expect(await cache.get('GET https://api.github.com/none')).toBeUndefined();
  });

  it('stores and reads an object', async () => {
    await cache.set('a', { etag: '"1"', body: { login: 'octocat' } });

    expect(await cache.get('a')).toEqual({ etag: '"1"', body: { login: 'octocat' } });
  });

  it('keeps an array as an array', async () => {
    await cache.set('list', { etag: '"2"', body: [{ name: 'x' }, { name: 'y' }] });

    expect(await cache.get('list')).toEqual({ etag: '"2"', body: [{ name: 'x' }, { name: 'y' }] });
  });

  it('overwrites the entry for the same key', async () => {
    await cache.set('same', { etag: '"1"', body: 1 });
    await cache.set('same', { etag: '"2"', body: 2 });

    expect(await cache.get('same')).toEqual({ etag: '"2"', body: 2 });
  });
});
