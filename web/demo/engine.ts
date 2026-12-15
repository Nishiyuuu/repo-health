import { categoryScores } from '../../src/analysis/report.js';
import { buildFixList } from '../../src/scoring/fixes.js';
import { describeMethodology } from '../../src/scoring/methodology.js';
import { classifyRepoType, compactFiles, countCodeFiles } from '../../src/scoring/paths.js';
import { RULES, findRule } from '../../src/scoring/ruleset.js';
import { evaluateRepo, profileScore } from '../../src/scoring/score.js';
import { RULESET_VERSION } from '../../src/scoring/config.js';
import type { FileEntry, RepoSnapshot, RuleResult } from '../../src/scoring/types.js';
import { DEMO_REPOS, type DemoFile, type DemoRepo } from './fixtures.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export { RULESET_VERSION, describeMethodology };

export type Phase = 'earlier' | 'now';

export type RepoRow = {
  id: number;
  fullName: string;
  description: string | null;
  language: string | null;
  topics: string[];
  isFork: boolean;
  isArchived: boolean;
  pushedAt: string | null;
  repoType: 'code' | 'docs' | 'config' | null;
  treeTruncated: boolean;
  score: number | null;
  skippedReason: string | null;
  codeFileCount: number;
  results: RuleResult[];
};

function toEntry(file: DemoFile): FileEntry {
  return typeof file === 'string' ? { path: file } : { path: file[0], size: file[1] };
}

function skippedReasonOf(repo: DemoRepo, includeForks: boolean): string | null {
  if (repo.isEmpty) return 'empty';
  if (repo.isArchived) return 'archived';
  if (repo.isFork && !includeForks) return 'fork';
  return null;
}

function snapshotOf(repo: DemoRepo, login: string, now: Date, phase: Phase): RepoSnapshot {
  const later =
    phase === 'now'
      ? []
      : repo.laterFiles.map((file) => (typeof file === 'string' ? file : file[0]));
  const files = repo.files.map(toEntry).filter((file) => !later.includes(file.path));
  const weeks = phase === 'now' ? repo.activeWeeks : repo.earlierActiveWeeks;
  // The earlier run happened five weeks ago.
  const shift = phase === 'now' ? 0 : 35;

  return {
    fullName: `${login}/${repo.name}`,
    isFork: repo.isFork,
    isArchived: repo.isArchived,
    defaultBranch: 'main',
    pushedAt:
      repo.pushedDaysAgo === null
        ? null
        : new Date(now.getTime() - (repo.pushedDaysAgo + shift) * DAY_MS),
    description: repo.description,
    topics: repo.topics,
    repoType: classifyRepoType(files),
    codeFileCount: countCodeFiles(files),
    treeTruncated: false,
    files: compactFiles(files),
    ...(repo.latestRun === undefined ? {} : { latestRun: repo.latestRun }),
    ...(repo.workflowTexts === undefined ? {} : { workflowTexts: repo.workflowTexts }),
    ...(weeks === undefined ? {} : { activeWeeks: weeks }),
    now: new Date(now.getTime() - shift * DAY_MS),
  };
}

// Runs the real rules on every repository of the made-up account.
export function scoreAccount(
  login: string,
  includeForks: boolean,
  now: Date,
  phase: Phase,
): RepoRow[] {
  return DEMO_REPOS.map((repo) => {
    const skippedReason = skippedReasonOf(repo, includeForks);
    const base = {
      id: repo.id,
      fullName: `${login}/${repo.name}`,
      description: repo.description,
      language: repo.language,
      topics: repo.topics,
      isFork: repo.isFork,
      isArchived: repo.isArchived,
      treeTruncated: false,
      skippedReason,
    };

    if (skippedReason !== null) {
      const pushed =
        repo.pushedDaysAgo === null
          ? null
          : new Date(now.getTime() - repo.pushedDaysAgo * DAY_MS).toISOString();
      return {
        ...base,
        pushedAt: pushed,
        repoType: null,
        score: null,
        codeFileCount: 0,
        results: [],
      };
    }

    const snapshot = snapshotOf(repo, login, now, phase);
    const { score, results } = evaluateRepo(snapshot);

    return {
      ...base,
      pushedAt: snapshot.pushedAt === null ? null : snapshot.pushedAt.toISOString(),
      repoType: snapshot.repoType,
      score,
      codeFileCount: snapshot.codeFileCount,
      results,
    };
  });
}

export function summaryParts(rows: RepoRow[]) {
  const scored = rows
    .filter((row) => row.score !== null)
    .map((row) => ({
      fullName: row.fullName,
      codeFileCount: row.codeFileCount,
      results: row.results,
    }));

  return {
    profileScore: profileScore(
      rows.map((row) => ({ score: row.score, codeFileCount: row.codeFileCount })),
    ),
    categories: categoryScores(scored),
    fixes: buildFixList(scored),
  };
}

export function ruleDetails(row: RepoRow) {
  return row.results.map((result) => {
    const rule = findRule(result.ruleId);

    return {
      ...result,
      title: rule?.title ?? result.ruleId,
      category: rule?.category ?? null,
      effort: rule?.effort ?? null,
    };
  });
}

export const RULE_COUNT = RULES.length;
