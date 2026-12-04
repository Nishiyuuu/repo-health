import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saveRateLimit } from '../../src/db/rate-limit-state.js';
import { createTestDb, databaseUrl, type TestDb } from '../helpers/db.js';
import { makeApp } from './helpers.js';

const NOW = new Date('2026-12-04T12:00:00Z');
const LATER = new Date('2026-12-04T12:30:00Z');

describe.skipIf(databaseUrl === undefined)('GET /api/status', () => {
  let testDb: TestDb;
  let app: FastifyInstance;

  beforeAll(async () => {
    testDb = await createTestDb();
    app = (await makeApp(testDb.db, { now: () => NOW, rateLimitThreshold: 50 })).app;
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  async function status() {
    const response = await app.inject({ method: 'GET', url: '/api/status' });

    expect(response.statusCode).toBe(200);

    return response.json();
  }

  it('is not paused before GitHub has been asked anything', async () => {
    expect(await status()).toEqual({ github: { paused: false, resumeAt: null } });
  });

  it('is not paused while there is enough budget', async () => {
    await saveRateLimit(testDb.db, { limit: 5000, remaining: 4000, resetAt: LATER });

    expect(await status()).toEqual({ github: { paused: false, resumeAt: null } });
  });

  it('says when analyses will continue once the budget runs low', async () => {
    await saveRateLimit(testDb.db, { limit: 5000, remaining: 10, resetAt: LATER });

    expect(await status()).toEqual({
      github: { paused: true, resumeAt: LATER.toISOString() },
    });
  });

  it('is not paused any more when the window has reset', async () => {
    await testDb.db.query(`UPDATE rate_limit_state SET reset_at = $1`, [
      new Date(NOW.getTime() - 1000),
    ]);

    expect(await status()).toEqual({ github: { paused: false, resumeAt: null } });
  });

  it('does not reveal the exact budget', async () => {
    await saveRateLimit(testDb.db, { limit: 5000, remaining: 10, resetAt: LATER });

    expect(JSON.stringify(await status())).not.toContain('remaining');
  });
});
