import type { Db } from './pool.js';

export type AnalysisStatus = 'queued' | 'running' | 'waiting_rate_limit' | 'done' | 'failed';

export type Account = {
  id: number;
  login: string;
  githubId: number | null;
};

export type Analysis = {
  id: string;
  accountId: number;
  rulesetVersion: string;
  status: AnalysisStatus;
  maxRepos: number;
  includeForks: boolean;
  profileScore: number | null;
  reposTotal: number | null;
  reposAnalyzed: number | null;
  resumeAt: Date | null;
  errorCode: string | null;
  createdAt: Date;
  finishedAt: Date | null;
};

type AnalysisRow = {
  id: string;
  account_id: string;
  ruleset_version: string;
  status: AnalysisStatus;
  max_repos: number;
  include_forks: boolean;
  profile_score: string | null;
  repos_total: number | null;
  repos_analyzed: number | null;
  resume_at: Date | null;
  error_code: string | null;
  created_at: Date;
  finished_at: Date | null;
};

const ANALYSIS_COLUMNS = `id, account_id, ruleset_version, status, max_repos, include_forks,
  profile_score, repos_total, repos_analyzed, resume_at, error_code, created_at, finished_at`;

function toAnalysis(row: AnalysisRow): Analysis {
  return {
    id: row.id,
    accountId: Number(row.account_id),
    rulesetVersion: row.ruleset_version,
    status: row.status,
    maxRepos: row.max_repos,
    includeForks: row.include_forks,
    profileScore: row.profile_score === null ? null : Number(row.profile_score),
    reposTotal: row.repos_total,
    reposAnalyzed: row.repos_analyzed,
    resumeAt: row.resume_at,
    errorCode: row.error_code,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export async function upsertAccount(db: Db, login: string, githubId?: number): Promise<Account> {
  const result = await db.query<{ id: string; login: string; github_id: string | null }>(
    `INSERT INTO github_accounts (login, github_id)
     VALUES (lower($1), $2)
     ON CONFLICT (login)
     DO UPDATE SET github_id = COALESCE(EXCLUDED.github_id, github_accounts.github_id),
                   deleted_at = NULL
     RETURNING id, login, github_id`,
    [login, githubId ?? null],
  );
  const row = result.rows[0];

  if (row === undefined) {
    throw new Error('upsertAccount returned no row');
  }

  return {
    id: Number(row.id),
    login: row.login,
    githubId: row.github_id === null ? null : Number(row.github_id),
  };
}

export type NewAnalysis = {
  accountId: number;
  rulesetVersion: string;
  maxRepos?: number;
  includeForks?: boolean;
};

export async function createAnalysis(db: Db, input: NewAnalysis): Promise<Analysis> {
  const result = await db.query<AnalysisRow>(
    `INSERT INTO analyses (account_id, ruleset_version, max_repos, include_forks)
     VALUES ($1, $2, COALESCE($3, 30), COALESCE($4, false))
     RETURNING ${ANALYSIS_COLUMNS}`,
    [input.accountId, input.rulesetVersion, input.maxRepos ?? null, input.includeForks ?? null],
  );
  const row = result.rows[0];

  if (row === undefined) {
    throw new Error('createAnalysis returned no row');
  }

  return toAnalysis(row);
}

export async function getAnalysis(db: Db, id: string): Promise<Analysis | null> {
  const result = await db.query<AnalysisRow>(
    `SELECT ${ANALYSIS_COLUMNS} FROM analyses WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];

  return row === undefined ? null : toAnalysis(row);
}

export type StatusChange = {
  resumeAt?: Date | null;
  errorCode?: string | null;
  finished?: boolean;
};

export async function setAnalysisStatus(
  db: Db,
  id: string,
  status: AnalysisStatus,
  change: StatusChange = {},
): Promise<void> {
  await db.query(
    `UPDATE analyses
     SET status = $2,
         resume_at = $3,
         error_code = $4,
         finished_at = CASE WHEN $5::boolean THEN now() ELSE finished_at END
     WHERE id = $1`,
    [id, status, change.resumeAt ?? null, change.errorCode ?? null, change.finished ?? false],
  );
}
