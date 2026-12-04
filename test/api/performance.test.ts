import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, databaseUrl, type TestDb } from '../helpers/db.js';
import { makeApp, seedAnalysis } from './helpers.js';

const REQUESTS = 300;
const CONCURRENCY = 10;
// The budget from the specification: finished results are served from the database in
// under 300 ms for 95 requests out of 100.
const P95_BUDGET_MS = 300;

function percentile(sorted: number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] ?? 0;
}

describe.skipIf(databaseUrl === undefined)('Reading a finished result under load', () => {
  let testDb: TestDb;
  let app: FastifyInstance;
  let analysisId: string;
  let snapshotId: number;

  beforeAll(async () => {
    testDb = await createTestDb();
    app = (await makeApp(testDb.db)).app;

    const repos = Array.from({ length: 30 }, (_, index) => ({
      fullName: `octocat/repo-${index}`,
      paths: ['README.md', 'LICENSE', 'src/index.ts', 'test/index.test.ts'],
    }));
    const seeded = await seedAnalysis(testDb.db, 'octocat', repos);

    analysisId = seeded.analysisId;
    snapshotId = seeded.snapshotIds['octocat/repo-0'] ?? 0;
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  async function measure(url: string): Promise<number> {
    const times: number[] = [];
    let next = 0;

    async function worker(): Promise<void> {
      while (next < REQUESTS) {
        next += 1;
        const started = performance.now();
        const response = await app.inject({ method: 'GET', url });

        times.push(performance.now() - started);
        expect(response.statusCode).toBe(200);
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

    return percentile(
      times.sort((a, b) => a - b),
      0.95,
    );
  }

  it('serves the summary within the budget', async () => {
    expect(await measure(`/api/analyses/${analysisId}`)).toBeLessThan(P95_BUDGET_MS);
  });

  it('serves the list of 30 repositories within the budget', async () => {
    expect(await measure(`/api/analyses/${analysisId}/repos`)).toBeLessThan(P95_BUDGET_MS);
  });

  it('serves one repository with all its rules within the budget', async () => {
    expect(await measure(`/api/analyses/${analysisId}/repos/${snapshotId}`)).toBeLessThan(
      P95_BUDGET_MS,
    );
  });

  it('serves the method page within the budget', async () => {
    expect(await measure('/api/methodology')).toBeLessThan(P95_BUDGET_MS);
  });
});
