import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadRateLimit, saveRateLimit } from '../src/db/rate-limit-state.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

const WINDOW_1 = new Date('2026-12-04T12:00:00Z');
const WINDOW_2 = new Date('2026-12-04T13:00:00Z');

describe.skipIf(databaseUrl === undefined)('rate limit state', () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  it('knows nothing before the first reading', async () => {
    expect(await loadRateLimit(testDb.db)).toBeNull();
  });

  it('stores and returns a reading', async () => {
    await saveRateLimit(testDb.db, { limit: 5000, remaining: 4000, resetAt: WINDOW_1 });

    expect(await loadRateLimit(testDb.db)).toEqual({
      limit: 5000,
      remaining: 4000,
      resetAt: WINDOW_1,
    });
  });

  it('keeps the lower remaining value inside one window', async () => {
    await saveRateLimit(testDb.db, { limit: 5000, remaining: 3000, resetAt: WINDOW_1 });
    // An older reading from the other process arrives late.
    await saveRateLimit(testDb.db, { limit: 5000, remaining: 3500, resetAt: WINDOW_1 });

    expect((await loadRateLimit(testDb.db))?.remaining).toBe(3000);
  });

  it('takes the new window as soon as it starts, even with more remaining', async () => {
    await saveRateLimit(testDb.db, { limit: 5000, remaining: 4999, resetAt: WINDOW_2 });

    expect(await loadRateLimit(testDb.db)).toEqual({
      limit: 5000,
      remaining: 4999,
      resetAt: WINDOW_2,
    });
  });
});
