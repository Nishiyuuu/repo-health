import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAnalysis, getAnalysis, upsertAccount } from '../src/db/analyses.js';
import { NotFoundError, RateLimitError } from '../src/github/errors.js';
import { claim, enqueue, type Job, type JobKind } from '../src/queue/queue.js';
import { createLogger } from '../src/log.js';
import { Metrics } from '../src/metrics.js';
import { RetryLaterError, Worker, type Handler } from '../src/worker/worker.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const seconds = (n: number) => new Date(NOW.getTime() + n * 1000);

describe.skipIf(databaseUrl === undefined)('Worker', () => {
  let testDb: TestDb;
  let analysisId: string;
  let clock: Date;

  beforeAll(async () => {
    testDb = await createTestDb();
    const account = await upsertAccount(testDb.db, 'worker-user');
    analysisId = (await createAnalysis(testDb.db, { accountId: account.id, rulesetVersion: 'v1' }))
      .id;
  });

  beforeEach(async () => {
    clock = NOW;
    await testDb.db.query('DELETE FROM jobs');
    await testDb.db.query(
      `UPDATE analyses SET status = 'queued', resume_at = NULL, error_code = NULL`,
    );
  });

  afterAll(async () => {
    await testDb.drop();
  });

  function makeWorker(handler: Handler, maxAttempts = 3) {
    const handlers: Record<JobKind, Handler> = {
      list_repos: handler,
      analyze_repo: handler,
      finalize: handler,
    };

    return new Worker({
      db: testDb.db,
      handlers,
      now: () => clock,
      maxAttempts,
      retryDelayMs: () => 10_000,
    });
  }

  async function jobState(): Promise<{ state: string; attempts: number; run_after: Date }> {
    const result = await testDb.db.query<{ state: string; attempts: number; run_after: Date }>(
      'SELECT state, attempts, run_after FROM jobs ORDER BY id LIMIT 1',
    );
    const row = result.rows[0];

    if (row === undefined) {
      throw new Error('no job');
    }

    return row;
  }

  it('returns false when there is nothing to do', async () => {
    expect(await makeWorker(async () => {}).runOnce()).toBe(false);
  });

  it('runs the handler for the claimed job and marks it done', async () => {
    const seen: Job[] = [];
    await enqueue(testDb.db, {
      analysisId,
      kind: 'list_repos',
      payload: { a: 1 },
      runAfter: seconds(-1),
    });

    const worked = await makeWorker(async (job) => {
      seen.push(job);
    }).runOnce();

    expect(worked).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.kind).toBe('list_repos');
    expect(seen[0]?.payload).toEqual({ a: 1 });
    expect((await jobState()).state).toBe('done');
  });

  it('sets the analysis to running while it works', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: seconds(-1) });
    let statusInside = '';

    await makeWorker(async () => {
      statusInside = (await getAnalysis(testDb.db, analysisId))?.status ?? '';
    }).runOnce();

    expect(statusInside).toBe('running');
  });

  it('retries a failing job later', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'analyze_repo', runAfter: seconds(-1) });

    await makeWorker(async () => {
      throw new Error('temporary');
    }).runOnce();

    const row = await jobState();
    expect(row.state).toBe('queued');
    expect(row.run_after).toEqual(seconds(10));
    expect(row.attempts).toBe(1);
  });

  it('fails the job and the analysis after the last attempt', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'analyze_repo', runAfter: seconds(-1) });
    const worker = makeWorker(async () => {
      throw new NotFoundError('/users/ghost');
    }, 2);

    await worker.runOnce();
    clock = seconds(11);
    await worker.runOnce();

    expect((await jobState()).state).toBe('failed');
    const analysis = await getAnalysis(testDb.db, analysisId);
    expect(analysis?.status).toBe('failed');
    expect(analysis?.errorCode).toBe('NotFoundError');
    expect(analysis?.finishedAt).not.toBeNull();
  });

  it('waits for the GitHub limit instead of failing', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'analyze_repo', runAfter: seconds(-1) });
    const resetSeconds = Math.floor(seconds(600).getTime() / 1000);

    await makeWorker(async () => {
      throw new RateLimitError(resetSeconds);
    }).runOnce();

    const row = await jobState();
    expect(row.state).toBe('queued');
    expect(row.attempts).toBe(0);
    expect(row.run_after).toEqual(seconds(600));
    const analysis = await getAnalysis(testDb.db, analysisId);
    expect(analysis?.status).toBe('waiting_rate_limit');
    expect(analysis?.resumeAt).toEqual(seconds(600));
  });

  it('does not touch the job again before the limit resets', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'analyze_repo', runAfter: seconds(-1) });
    const resetSeconds = Math.floor(seconds(600).getTime() / 1000);
    const worker = makeWorker(async () => {
      throw new RateLimitError(resetSeconds);
    });
    await worker.runOnce();

    clock = seconds(300);

    expect(await worker.runOnce()).toBe(false);
  });

  it('puts a job back without counting the attempt when the handler asks to wait', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: seconds(-1) });

    await makeWorker(async () => {
      throw new RetryLaterError(seconds(2));
    }).runOnce();

    const row = await jobState();
    expect(row.state).toBe('queued');
    expect(row.attempts).toBe(0);
    expect(row.run_after).toEqual(seconds(2));
    expect((await getAnalysis(testDb.db, analysisId))?.status).toBe('running');
  });

  it('picks up a job whose worker died', async () => {
    await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: seconds(-1) });
    await claim(testDb.db, NOW);
    clock = seconds(6 * 60);

    const worked = await makeWorker(async () => {}).runOnce();

    expect(worked).toBe(true);
    expect((await jobState()).state).toBe('done');
  });

  it('logs finished jobs and counts them', async () => {
    const lines: string[] = [];
    const metrics = new Metrics();
    await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: seconds(-1) });
    const worker = new Worker({
      db: testDb.db,
      handlers: {
        list_repos: async () => {},
        analyze_repo: async () => {},
        finalize: async () => {},
      },
      now: () => clock,
      log: createLogger((line) => lines.push(line)),
      metrics,
    });

    await worker.runOnce();

    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
      level: 'info',
      msg: 'job done',
      kind: 'finalize',
    });
    expect(metrics.value('jobs_total', { kind: 'finalize', result: 'done' })).toBe(1);
  });

  it('logs a failed job without the error message, which may carry sensitive text', async () => {
    const lines: string[] = [];
    const metrics = new Metrics();
    await enqueue(testDb.db, { analysisId, kind: 'finalize', runAfter: seconds(-1) });
    const worker = new Worker({
      db: testDb.db,
      handlers: {
        list_repos: async () => {},
        analyze_repo: async () => {},
        finalize: async () => {
          throw new Error('connect failed for postgres://user:secret@host/db');
        },
      },
      now: () => clock,
      log: createLogger((line) => lines.push(line)),
      metrics,
    });

    await worker.runOnce();

    expect(lines.join('\n')).not.toContain('secret');
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ level: 'warn', msg: 'job failed' });
    expect(metrics.value('jobs_total', { kind: 'finalize', result: 'error' })).toBe(1);
  });

  it('stops the loop when the signal is aborted', async () => {
    const controller = new AbortController();
    const worker = makeWorker(async () => {});

    const running = worker.run(controller.signal, 5);
    controller.abort();

    await expect(running).resolves.toBeUndefined();
  });
});
