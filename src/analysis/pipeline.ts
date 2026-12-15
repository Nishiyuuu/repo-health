import { getAnalysis, setAnalysisStatus } from '../db/analyses.js';
import type { Db } from '../db/pool.js';
import { GitHubApiError, NetworkError, NotFoundError, RateLimitError } from '../github/errors.js';
import type { GitHubClient } from '../github/client.js';
import type { Repo } from '../github/schema.js';
import { RepoSchema } from '../github/schema.js';
import { enqueue, type Job, type JobKind } from '../queue/queue.js';
import { ACTIVITY_WINDOW_WEEKS } from '../scoring/config.js';
import { isTestPath, isWorkflowFile } from '../scoring/paths.js';
import { profileScore, evaluateRepo } from '../scoring/score.js';
import { buildSnapshot, countActiveWeeks } from '../scoring/snapshot.js';
import type { FileEntry, LatestRun } from '../scoring/types.js';
import type { Metrics } from '../metrics.js';
import { RetryLaterError, type Handler } from '../worker/worker.js';

export type GitHubApi = Pick<
  GitHubClient,
  'listRepos' | 'getTree' | 'getPartialTree' | 'getLatestRun' | 'getFileText' | 'getCommitDates'
>;

export type PipelineDeps = {
  db: Db;
  github: GitHubApi;
  now?: () => Date;
  metrics?: Metrics;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const FINALIZE_RECHECK_MS = 2_000;
const FINALIZE_FIRST_DELAY_MS = 3_000;
const MAX_WORKFLOW_FILES = 3;
const PARTIAL_TREE_BUDGET = 6;
const PARTIAL_TREE_FOLDERS = ['.github', 'test', 'tests', '__tests__', 'spec', 'specs'];
const GIVE_UP_AFTER_ATTEMPTS = 2;

type SkipReason = 'fork' | 'archived' | 'limit' | 'not_found' | 'empty' | 'fetch_failed';

function pushedTime(repo: Repo): number {
  return repo.pushed_at === null ? 0 : new Date(repo.pushed_at).getTime();
}

function splitFullName(fullName: string): [string, string] {
  const [owner, name] = fullName.split('/');

  if (owner === undefined || name === undefined) {
    throw new Error(`Bad repository name: ${fullName}`);
  }

  return [owner, name];
}

async function insertSkipped(
  db: Pick<Db, 'query'>,
  analysisId: string,
  repo: Repo,
  reason: SkipReason,
): Promise<void> {
  await db.query(
    `INSERT INTO repo_snapshots
       (analysis_id, full_name, is_fork, is_archived, default_branch, pushed_at,
        description, language, topics, skipped_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
     ON CONFLICT (analysis_id, full_name)
     DO UPDATE SET skipped_reason = EXCLUDED.skipped_reason, score = NULL`,
    [
      analysisId,
      repo.full_name,
      repo.fork,
      repo.archived,
      repo.default_branch,
      repo.pushed_at,
      repo.description,
      repo.language,
      JSON.stringify(repo.topics),
      reason,
    ],
  );
}

export async function handleListRepos(deps: PipelineDeps, job: Job): Promise<void> {
  const analysis = await getAnalysis(deps.db, job.analysisId);

  if (analysis === null) {
    throw new Error(`Analysis ${job.analysisId} does not exist`);
  }

  const accountRow = await deps.db.query<{ login: string }>(
    'SELECT login FROM github_accounts WHERE id = $1',
    [analysis.accountId],
  );
  const login = accountRow.rows[0]?.login;

  if (login === undefined) {
    throw new Error(`Account ${analysis.accountId} does not exist`);
  }

  const repos = await deps.github.listRepos(login);
  const eligible: Repo[] = [];
  const skipped: { repo: Repo; reason: SkipReason }[] = [];

  for (const repo of repos) {
    if (repo.archived) {
      skipped.push({ repo, reason: 'archived' });
    } else if (repo.fork && !analysis.includeForks) {
      skipped.push({ repo, reason: 'fork' });
    } else {
      eligible.push(repo);
    }
  }

  eligible.sort((a, b) => pushedTime(b) - pushedTime(a));
  const selected = eligible.slice(0, analysis.maxRepos);

  for (const repo of eligible.slice(analysis.maxRepos)) {
    skipped.push({ repo, reason: 'limit' });
  }

  const now = (deps.now ?? (() => new Date()))();
  const client = await deps.db.connect();

  try {
    await client.query('BEGIN');

    for (const { repo, reason } of skipped) {
      await insertSkipped(client, analysis.id, repo, reason);
    }

    for (const repo of selected) {
      await enqueue(client, {
        analysisId: analysis.id,
        kind: 'analyze_repo',
        payload: { repo },
        runAfter: now,
      });
    }

    await enqueue(client, {
      analysisId: analysis.id,
      kind: 'finalize',
      runAfter: new Date(now.getTime() + FINALIZE_FIRST_DELAY_MS),
    });
    await client.query('UPDATE analyses SET repos_total = $2, repos_analyzed = $3 WHERE id = $1', [
      analysis.id,
      repos.length,
      selected.length,
    ]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

type Fetched = {
  files: FileEntry[];
  treeTruncated: boolean;
  latestRun?: LatestRun | null;
  workflowTexts?: string[];
  activeWeeks?: number;
};

async function fetchRepoData(deps: PipelineDeps, repo: Repo, now: Date): Promise<Fetched> {
  const [owner, name] = splitFullName(repo.full_name);
  let tree = await deps.github.getTree(owner, name, repo.default_branch);

  if (tree.truncated) {
    tree = await deps.github.getPartialTree(
      owner,
      name,
      repo.default_branch,
      PARTIAL_TREE_FOLDERS,
      PARTIAL_TREE_BUDGET,
    );
  }

  const files: FileEntry[] = tree.tree
    .filter((entry) => entry.type === 'blob')
    .map((entry) =>
      entry.size === undefined ? { path: entry.path } : { path: entry.path, size: entry.size },
    );
  const workflowPaths = files.map((file) => file.path).filter(isWorkflowFile);
  const fetched: Fetched = { files, treeTruncated: tree.truncated };

  if (workflowPaths.length > 0) {
    fetched.latestRun = await deps.github.getLatestRun(owner, name, repo.default_branch);

    if (files.some((file) => isTestPath(file.path))) {
      const texts: string[] = [];

      for (const path of workflowPaths.slice(0, MAX_WORKFLOW_FILES)) {
        const text = await deps.github.getFileText(owner, name, path, repo.default_branch);

        if (text !== null) {
          texts.push(text);
        }
      }

      fetched.workflowTexts = texts;
    }
  }

  if (!repo.archived) {
    const since = new Date(now.getTime() - ACTIVITY_WINDOW_WEEKS * WEEK_MS);
    fetched.activeWeeks = countActiveWeeks(
      await deps.github.getCommitDates(owner, name, since),
      now,
    );
  }

  return fetched;
}

function skipReasonFor(error: unknown, attempts: number): SkipReason | null {
  if (error instanceof NotFoundError) {
    return 'not_found';
  }

  if (error instanceof GitHubApiError && error.status === 409) {
    return 'empty';
  }

  const transient = error instanceof NetworkError || error instanceof GitHubApiError;

  return transient && attempts >= GIVE_UP_AFTER_ATTEMPTS ? 'fetch_failed' : null;
}

export async function handleAnalyzeRepo(deps: PipelineDeps, job: Job): Promise<void> {
  const payload = job.payload as { repo?: unknown };
  const repo = RepoSchema.parse(payload.repo);
  const now = (deps.now ?? (() => new Date()))();
  let fetched: Fetched;

  try {
    fetched = await fetchRepoData(deps, repo, now);
  } catch (error) {
    if (error instanceof RateLimitError) {
      throw error;
    }

    const reason = skipReasonFor(error, job.attempts);

    if (reason === null) {
      throw error;
    }

    await insertSkipped(deps.db, job.analysisId, repo, reason);

    return;
  }

  const snapshot = buildSnapshot({ repo, now, ...fetched });
  const { score, results } = evaluateRepo(snapshot);
  const client = await deps.db.connect();

  try {
    await client.query('BEGIN');

    const saved = await client.query<{ id: string }>(
      `INSERT INTO repo_snapshots
         (analysis_id, full_name, is_fork, is_archived, default_branch, pushed_at, repo_type,
          tree_truncated, paths, score, skipped_reason, description, language, topics, code_files)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, NULL, $11, $12, $13::jsonb, $14)
       ON CONFLICT (analysis_id, full_name) DO UPDATE SET
         repo_type = EXCLUDED.repo_type, tree_truncated = EXCLUDED.tree_truncated,
         paths = EXCLUDED.paths, score = EXCLUDED.score, skipped_reason = NULL,
         description = EXCLUDED.description, language = EXCLUDED.language,
         topics = EXCLUDED.topics, code_files = EXCLUDED.code_files
       RETURNING id`,
      [
        job.analysisId,
        repo.full_name,
        repo.fork,
        repo.archived,
        repo.default_branch,
        repo.pushed_at,
        snapshot.repoType,
        snapshot.treeTruncated,
        JSON.stringify(snapshot.files),
        score,
        repo.description,
        repo.language,
        JSON.stringify(repo.topics),
        snapshot.codeFileCount,
      ],
    );
    const snapshotId = saved.rows[0]?.id;

    if (snapshotId === undefined) {
      throw new Error('Snapshot was not saved');
    }

    await client.query('DELETE FROM rule_results WHERE snapshot_id = $1', [snapshotId]);

    for (const result of results) {
      await client.query(
        `INSERT INTO rule_results (snapshot_id, rule_id, applicable, points, max_points, evidence, advice)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          snapshotId,
          result.ruleId,
          result.applicable,
          result.points,
          result.maxPoints,
          result.evidence,
          result.advice,
        ],
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function handleFinalize(deps: PipelineDeps, job: Job): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  const pending = await deps.db.query<{ count: string }>(
    `SELECT count(*) FROM jobs
     WHERE analysis_id = $1 AND kind = 'analyze_repo' AND state IN ('queued', 'running')`,
    [job.analysisId],
  );

  if (Number(pending.rows[0]?.count ?? 0) > 0) {
    throw new RetryLaterError(new Date(now.getTime() + FINALIZE_RECHECK_MS));
  }

  const scored = await deps.db.query<{ score: string; code_files: number }>(
    'SELECT score, code_files FROM repo_snapshots WHERE analysis_id = $1 AND score IS NOT NULL',
    [job.analysisId],
  );
  const total = profileScore(
    scored.rows.map((row) => ({ score: Number(row.score), codeFileCount: row.code_files })),
  );

  await deps.db.query('UPDATE analyses SET profile_score = $2, repos_analyzed = $3 WHERE id = $1', [
    job.analysisId,
    total,
    scored.rows.length,
  ]);
  await setAnalysisStatus(deps.db, job.analysisId, 'done', { finished: true });

  const started = await getAnalysis(deps.db, job.analysisId);

  if (started !== null && deps.metrics !== undefined) {
    deps.metrics.set(
      'last_analysis_duration_seconds',
      (now.getTime() - started.createdAt.getTime()) / 1000,
    );
    deps.metrics.increment('analyses_finished_total');
  }
}

export function createHandlers(deps: PipelineDeps): Record<JobKind, Handler> {
  return {
    list_repos: (job) => handleListRepos(deps, job),
    analyze_repo: (job) => handleAnalyzeRepo(deps, job),
    finalize: (job) => handleFinalize(deps, job),
  };
}
