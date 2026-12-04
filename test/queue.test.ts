import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAnalysis, upsertAccount } from '../src/db/analyses.js';
import { claim, complete, enqueue, fail, recoverStale, reschedule } from '../src/queue/queue.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

describe.skipIf(databaseUrl === undefined)('queue', () => {
  let testDb: TestDb;
  let analysisId: string;

  beforeAll(async () => {
    testDb = await createTestDb();
    const account = await upsertAccount(testDb.db, 'queue-user');
    analysisId = (await createAnalysis(testDb.db, { accountId: account.id, rulesetVersion: 'v1' }))
      .id;
  });

  beforeEach(async () => {
    await testDb.db.query('DELETE FROM jobs');
  });

  afterAll(async () => {
    await testDb.drop();
  });

  async function jobRow(id: number) {
    const result = await testDb.db.query<{
      state: string;
      attempts: number;
      run_after: Date;
      last_error: string | null;
      locked_at: Date | null;
    }>('SELECT state, attempts, run_after, last_error, locked_at FROM jobs WHERE id = $1', [id]);

    return result.rows[0];
  }

  it('returns null when the queue is empty', async () => {
    expect(await claim(testDb.db, NOW)).toBeNull();
  });

  it('claims a queued job and marks it running', async () => {
    const id = await enqueue(testDb.db, {
      analysisId,
      kind: 'analyze_repo',
      payload: { fullName: 'octocat/hello' },
      runAfter: minutes(-1),
    });

    const job = await claim(testDb.db, NOW);

    expect(job).toEqual({
      id,
      analysisId,
      kind: 'analyze_repo',
      payload: { fullName: 'octocat/hello' },
      attempts: 1,
    });
    expect((await jobRow(id))?.state).toBe('running');
    expect((await jobRow(id))?.locked_at).toEqual(NOW);
  });

  it('does not hand out the same job twice', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'list_repos', runAfter: minutes(-1) });

    expect(await claim(testDb.db, NOW)).not.toBeNull();
    expect(await claim(testDb.db, NOW)).toBeNull();
  });

  it('skips jobs that are not due yet', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'list_repos', runAfter: minutes(5) });

    expect(await claim(testDb.db, NOW)).toBeNull();
    expect(await claim(testDb.db, minutes(6))).not.toBeNull();
  });

  it('takes jobs in order of their run time', async () => {
    const later = await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: minutes(-1) });
    const earlier = await enqueue(testDb.db, {
      analysisId,
      kind: 'list_repos',
      runAfter: minutes(-10),
    });

    expect((await claim(testDb.db, NOW))?.id).toBe(earlier);
    expect((await claim(testDb.db, NOW))?.id).toBe(later);
  });

  it('gives different jobs to workers that claim at the same time', async () => {
    for (let i = 0; i < 8; i++) {
      await enqueue(testDb.db, { analysisId, kind: 'analyze_repo', runAfter: minutes(-1) });
    }

    const claimed = await Promise.all(Array.from({ length: 8 }, () => claim(testDb.db, NOW)));
    const ids = claimed.map((job) => job?.id);

    expect(ids.every((id) => id !== undefined)).toBe(true);
    expect(new Set(ids).size).toBe(8);
  });

  it('marks a job done', async () => {
    const id = await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: minutes(-1) });
    await claim(testDb.db, NOW);

    await complete(testDb.db, id);

    expect((await jobRow(id))?.state).toBe('done');
    expect((await jobRow(id))?.locked_at).toBeNull();
  });

  it('puts a failed job back for a retry and remembers the error', async () => {
    const id = await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: minutes(-1) });
    await claim(testDb.db, NOW);

    await fail(testDb.db, id, 'boom', minutes(2));

    const row = await jobRow(id);
    expect(row?.state).toBe('queued');
    expect(row?.run_after).toEqual(minutes(2));
    expect(row?.last_error).toBe('boom');
    expect(row?.attempts).toBe(1);
  });

  it('marks a job failed for good when there is no retry time', async () => {
    const id = await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: minutes(-1) });
    await claim(testDb.db, NOW);

    await fail(testDb.db, id, 'boom', null);

    expect((await jobRow(id))?.state).toBe('failed');
  });

  it('reschedules a job without counting the attempt', async () => {
    const id = await enqueue(testDb.db, {
      analysisId,
      kind: 'analyze_repo',
      runAfter: minutes(-1),
    });
    await claim(testDb.db, NOW);

    await reschedule(testDb.db, id, minutes(30));

    const row = await jobRow(id);
    expect(row?.state).toBe('queued');
    expect(row?.attempts).toBe(0);
    expect(await claim(testDb.db, minutes(10))).toBeNull();
    expect((await claim(testDb.db, minutes(31)))?.id).toBe(id);
  });

  it('recovers a job whose worker died', async () => {
    const id = await enqueue(testDb.db, {
      analysisId,
      kind: 'analyze_repo',
      runAfter: minutes(-1),
    });
    await claim(testDb.db, NOW);

    expect(await recoverStale(testDb.db, minutes(2), 5 * 60_000)).toBe(0);
    expect(await recoverStale(testDb.db, minutes(6), 5 * 60_000)).toBe(1);

    expect((await jobRow(id))?.state).toBe('queued');
    expect((await claim(testDb.db, minutes(6)))?.id).toBe(id);
  });
});
