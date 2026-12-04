import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, databaseUrl, type TestDb } from '../helpers/db.js';
import { makeApp, seedAnalysis } from './helpers.js';

describe.skipIf(databaseUrl === undefined)('GET /api/accounts/:login/history', () => {
  let testDb: TestDb;
  let app: FastifyInstance;

  beforeAll(async () => {
    testDb = await createTestDb();
    app = (await makeApp(testDb.db)).app;
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  async function setScore(analysisId: string, score: number, finishedAt: string) {
    await testDb.db.query(
      'UPDATE analyses SET profile_score = $2, finished_at = $3 WHERE id = $1',
      [analysisId, score, finishedAt],
    );
  }

  it('lists finished analyses of an account, newest first', async () => {
    const first = await seedAnalysis(testDb.db, 'octocat', [{ fullName: 'octocat/a' }]);
    const second = await seedAnalysis(testDb.db, 'octocat', [{ fullName: 'octocat/a' }], {
      includeForks: true,
    });

    await setScore(first.analysisId, 40, '2026-11-01T10:00:00Z');
    await setScore(second.analysisId, 65.5, '2026-12-01T10:00:00Z');

    const response = await app.inject({ method: 'GET', url: '/api/accounts/OctoCat/history' });

    expect(response.statusCode).toBe(200);

    const body = response.json();

    expect(body.login).toBe('octocat');
    expect(body.entries.map((entry: { id: string }) => entry.id)).toEqual([
      second.analysisId,
      first.analysisId,
    ]);
    expect(body.entries[0]).toEqual({
      id: second.analysisId,
      rulesetVersion: 'v1',
      stale: false,
      includeForks: true,
      profileScore: 65.5,
      reposAnalyzed: 1,
      finishedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('leaves out analyses that are not finished', async () => {
    await seedAnalysis(testDb.db, 'pending-user', [{ fullName: 'pending-user/a' }], {
      done: false,
    });

    const response = await app.inject({ method: 'GET', url: '/api/accounts/pending-user/history' });

    expect(response.statusCode).toBe(200);
    expect(response.json().entries).toEqual([]);
  });

  it('marks results of an older ruleset', async () => {
    const { analysisId } = await seedAnalysis(testDb.db, 'old-rules', [
      { fullName: 'old-rules/a' },
    ]);

    await testDb.db.query(`UPDATE analyses SET ruleset_version = 'v0' WHERE id = $1`, [analysisId]);

    const response = await app.inject({ method: 'GET', url: '/api/accounts/old-rules/history' });

    expect(response.json().entries[0]).toMatchObject({ rulesetVersion: 'v0', stale: true });
  });

  it.each(['nobody-here', '..', 'a b', '-bad', 'x'.repeat(40)])(
    'answers 404 for %j',
    async (login) => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/accounts/${encodeURIComponent(login)}/history`,
      });

      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe('NOT_FOUND');
    },
  );
});
