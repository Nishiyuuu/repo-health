import { setAnalysisStatus } from '../db/analyses.js';
import type { Db } from '../db/pool.js';
import { RateLimitError } from '../github/errors.js';
import { silentLogger, type Logger } from '../log.js';
import type { Metrics } from '../metrics.js';
import {
  claim,
  complete,
  fail,
  recoverStale,
  reschedule,
  type Job,
  type JobKind,
} from '../queue/queue.js';

export type Handler = (job: Job) => Promise<void>;

// A handler throws this when it cannot go on yet, for example while other jobs are still running.
// The job goes back to the queue and the attempt is not counted.
export class RetryLaterError extends Error {
  readonly runAfter: Date;

  constructor(runAfter: Date) {
    super(`Retry later, at ${runAfter.toISOString()}`);
    this.name = 'RetryLaterError';
    this.runAfter = runAfter;
  }
}

export type WorkerOptions = {
  db: Db;
  handlers: Record<JobKind, Handler>;
  now?: () => Date;
  maxAttempts?: number;
  staleAfterMs?: number;
  retryDelayMs?: (attempt: number) => number;
  log?: Logger;
  metrics?: Metrics;
};

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_STALE_AFTER_MS = 5 * 60_000;

function defaultRetryDelay(attempt: number): number {
  return 5_000 * 2 ** (attempt - 1);
}

export class Worker {
  private readonly db: Db;
  private readonly handlers: Record<JobKind, Handler>;
  private readonly now: () => Date;
  private readonly maxAttempts: number;
  private readonly staleAfterMs: number;
  private readonly retryDelayMs: (attempt: number) => number;
  private readonly log: Logger;
  private readonly metrics: Metrics | undefined;

  constructor(options: WorkerOptions) {
    this.db = options.db;
    this.handlers = options.handlers;
    this.now = options.now ?? (() => new Date());
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
    this.retryDelayMs = options.retryDelayMs ?? defaultRetryDelay;
    this.log = options.log ?? silentLogger;
    this.metrics = options.metrics;
  }

  // Takes one job if there is one. Returns false when the queue had nothing to do.
  async runOnce(): Promise<boolean> {
    await recoverStale(this.db, this.now(), this.staleAfterMs);

    const job = await claim(this.db, this.now());

    if (job === null) {
      return false;
    }

    await setAnalysisStatus(this.db, job.analysisId, 'running');

    const startedAt = Date.now();

    try {
      await this.handlers[job.kind](job);
      await complete(this.db, job.id);
      this.log('info', 'job done', { jobId: job.id, kind: job.kind, ms: Date.now() - startedAt });
      this.metrics?.increment('jobs_total', { kind: job.kind, result: 'done' });
    } catch (error) {
      await this.handleFailure(job, error);
    }

    return true;
  }

  async run(signal: AbortSignal, idleMs = 1_000): Promise<void> {
    while (!signal.aborted) {
      const worked = await this.runOnce();

      if (!worked) {
        await sleep(idleMs, signal);
      }
    }
  }

  private async handleFailure(job: Job, error: unknown): Promise<void> {
    const result =
      error instanceof RateLimitError
        ? 'rate_limited'
        : error instanceof RetryLaterError
          ? 'waiting'
          : 'error';

    this.metrics?.increment('jobs_total', { kind: job.kind, result });

    if (result === 'error') {
      this.log('warn', 'job failed', {
        jobId: job.id,
        kind: job.kind,
        attempt: job.attempts,
        error: error instanceof Error ? error.name : 'unknown',
      });
    } else {
      this.log('info', 'job postponed', { jobId: job.id, kind: job.kind, reason: result });
    }

    if (error instanceof RateLimitError) {
      await reschedule(this.db, job.id, error.resetAt);
      await setAnalysisStatus(this.db, job.analysisId, 'waiting_rate_limit', {
        resumeAt: error.resetAt,
      });

      return;
    }

    if (error instanceof RetryLaterError) {
      await reschedule(this.db, job.id, error.runAfter);

      return;
    }

    const message = error instanceof Error ? error.message : String(error);

    if (job.attempts < this.maxAttempts) {
      const retryAt = new Date(this.now().getTime() + this.retryDelayMs(job.attempts));
      await fail(this.db, job.id, message, retryAt);

      return;
    }

    await fail(this.db, job.id, message, null);
    await setAnalysisStatus(this.db, job.analysisId, 'failed', {
      errorCode: error instanceof Error ? error.name : 'UNKNOWN',
      finished: true,
    });
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);

    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }

    signal.addEventListener('abort', done);
  });
}
