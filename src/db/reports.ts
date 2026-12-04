import type { RuleResult } from '../scoring/types.js';
import type { Queryable } from './pool.js';

export type SnapshotRow = {
  id: number;
  fullName: string;
  isFork: boolean;
  isArchived: boolean;
  defaultBranch: string;
  pushedAt: Date | null;
  repoType: 'code' | 'docs' | 'config' | null;
  treeTruncated: boolean;
  score: number | null;
  skippedReason: string | null;
  description: string | null;
  language: string | null;
  topics: string[];
  codeFiles: number;
};

type RawSnapshot = {
  id: string;
  full_name: string;
  is_fork: boolean;
  is_archived: boolean;
  default_branch: string;
  pushed_at: Date | null;
  repo_type: 'code' | 'docs' | 'config' | null;
  tree_truncated: boolean;
  score: string | null;
  skipped_reason: string | null;
  description: string | null;
  language: string | null;
  topics: string[];
  code_files: number;
};

const SNAPSHOT_COLUMNS = `id, full_name, is_fork, is_archived, default_branch, pushed_at, repo_type,
  tree_truncated, score, skipped_reason, description, language, topics, code_files`;

function toSnapshot(row: RawSnapshot): SnapshotRow {
  return {
    id: Number(row.id),
    fullName: row.full_name,
    isFork: row.is_fork,
    isArchived: row.is_archived,
    defaultBranch: row.default_branch,
    pushedAt: row.pushed_at,
    repoType: row.repo_type,
    treeTruncated: row.tree_truncated,
    score: row.score === null ? null : Number(row.score),
    skippedReason: row.skipped_reason,
    description: row.description,
    language: row.language,
    topics: row.topics,
    codeFiles: row.code_files,
  };
}

export async function listSnapshots(db: Queryable, analysisId: string): Promise<SnapshotRow[]> {
  const result = await db.query<RawSnapshot>(
    `SELECT ${SNAPSHOT_COLUMNS} FROM repo_snapshots WHERE analysis_id = $1 ORDER BY full_name`,
    [analysisId],
  );

  return result.rows.map(toSnapshot);
}

export async function getSnapshot(
  db: Queryable,
  analysisId: string,
  snapshotId: number,
): Promise<SnapshotRow | null> {
  const result = await db.query<RawSnapshot>(
    `SELECT ${SNAPSHOT_COLUMNS} FROM repo_snapshots WHERE analysis_id = $1 AND id = $2`,
    [analysisId, snapshotId],
  );
  const row = result.rows[0];

  return row === undefined ? null : toSnapshot(row);
}

type RawResult = {
  snapshot_id: string;
  rule_id: string;
  applicable: boolean;
  points: string;
  max_points: string;
  evidence: string | null;
  advice: string | null;
};

function toResult(row: RawResult): RuleResult {
  return {
    ruleId: row.rule_id,
    applicable: row.applicable,
    points: Number(row.points),
    maxPoints: Number(row.max_points),
    evidence: row.evidence ?? '',
    advice: row.advice,
  };
}

export async function getRuleResults(db: Queryable, snapshotId: number): Promise<RuleResult[]> {
  const result = await db.query<RawResult>(
    `SELECT snapshot_id, rule_id, applicable, points, max_points, evidence, advice
     FROM rule_results WHERE snapshot_id = $1 ORDER BY rule_id`,
    [snapshotId],
  );

  return result.rows.map(toResult);
}

export type ScoredRepoResults = {
  snapshotId: number;
  fullName: string;
  codeFileCount: number;
  results: RuleResult[];
};

export async function getScoredResults(
  db: Queryable,
  analysisId: string,
): Promise<ScoredRepoResults[]> {
  const result = await db.query<RawResult & { full_name: string; code_files: number }>(
    `SELECT r.snapshot_id, r.rule_id, r.applicable, r.points, r.max_points, r.evidence, r.advice,
            s.full_name, s.code_files
     FROM rule_results r JOIN repo_snapshots s ON s.id = r.snapshot_id
     WHERE s.analysis_id = $1 AND s.score IS NOT NULL
     ORDER BY s.full_name, r.rule_id`,
    [analysisId],
  );
  const bySnapshot = new Map<number, ScoredRepoResults>();

  for (const row of result.rows) {
    const id = Number(row.snapshot_id);
    const entry = bySnapshot.get(id) ?? {
      snapshotId: id,
      fullName: row.full_name,
      codeFileCount: row.code_files,
      results: [],
    };

    entry.results.push(toResult(row));
    bySnapshot.set(id, entry);
  }

  return [...bySnapshot.values()];
}

export async function getLoginOfAnalysis(
  db: Queryable,
  analysisId: string,
): Promise<string | null> {
  const result = await db.query<{ login: string }>(
    `SELECT a.login FROM github_accounts a JOIN analyses n ON n.account_id = a.id WHERE n.id = $1`,
    [analysisId],
  );

  return result.rows[0]?.login ?? null;
}
