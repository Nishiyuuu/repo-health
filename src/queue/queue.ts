import type { Db, Queryable } from '../db/pool.js';

export type JobKind = 'list_repos' | 'analyze_repo' | 'finalize';

export type Job = {
  id: number;
  analysisId: string;
  kind: JobKind;
  payload: unknown;
  attempts: number;
};

type JobRow = {
  id: string;
  analysis_id: string;
  kind: JobKind;
  payload: unknown;
  attempts: number;
};

export type NewJob = {
  analysisId: string;
  kind: JobKind;
  payload?: unknown;
  runAfter?: Date;
};

export async function enqueue(db: Queryable, job: NewJob): Promise<number> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO jobs (analysis_id, kind, payload, run_after)
     VALUES ($1, $2, $3::jsonb, COALESCE($4, now()))
     RETURNING id`,
    [job.analysisId, job.kind, JSON.stringify(job.payload ?? {}), job.runAfter ?? null],
  );
  const row = result.rows[0];

  if (row === undefined) {
    throw new Error('enqueue returned no row');
  }

  return Number(row.id);
}

// SKIP LOCKED lets several workers call this at once: each one gets a different job
// and nobody waits for a row another worker has already taken.
export async function claim(db: Db, now: Date): Promise<Job | null> {
  const result = await db.query<JobRow>(
    `UPDATE jobs
     SET state = 'running', locked_at = $1, attempts = attempts + 1
     WHERE id = (
       SELECT id FROM jobs
       WHERE state = 'queued' AND run_after <= $1
       ORDER BY run_after, id
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     RETURNING id, analysis_id, kind, payload, attempts`,
    [now],
  );
  const row = result.rows[0];

  if (row === undefined) {
    return null;
  }

  return {
    id: Number(row.id),
    analysisId: row.analysis_id,
    kind: row.kind,
    payload: row.payload,
    attempts: row.attempts,
  };
}

export async function complete(db: Db, id: number): Promise<void> {
  await db.query(`UPDATE jobs SET state = 'done', locked_at = NULL WHERE id = $1`, [id]);
}

export async function fail(db: Db, id: number, error: string, retryAt: Date | null): Promise<void> {
  await db.query(
    `UPDATE jobs
     SET state = CASE WHEN $3::timestamptz IS NULL THEN 'failed' ELSE 'queued' END,
         run_after = COALESCE($3::timestamptz, run_after),
         locked_at = NULL,
         last_error = $2
     WHERE id = $1`,
    [id, error, retryAt],
  );
}

// Put a job back without counting the attempt, for example while we wait for the GitHub limit.
export async function reschedule(db: Db, id: number, runAfter: Date): Promise<void> {
  await db.query(
    `UPDATE jobs
     SET state = 'queued', run_after = $2, locked_at = NULL, attempts = GREATEST(attempts - 1, 0)
     WHERE id = $1`,
    [id, runAfter],
  );
}

// A worker that died leaves its job in 'running'. Give such jobs back to the queue.
export async function recoverStale(db: Db, now: Date, olderThanMs: number): Promise<number> {
  const result = await db.query(
    `UPDATE jobs
     SET state = 'queued', locked_at = NULL
     WHERE state = 'running' AND locked_at < $1::timestamptz - make_interval(secs => $2)`,
    [now, olderThanMs / 1000],
  );

  return result.rowCount ?? 0;
}
