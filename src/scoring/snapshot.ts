import { ACTIVITY_WINDOW_WEEKS } from './config.js';
import { classifyRepoType, compactFiles, countCodeFiles } from './paths.js';
import type { Repo } from '../github/schema.js';
import type { FileEntry, LatestRun, RepoSnapshot } from './types.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type SnapshotInput = {
  repo: Repo;
  files: FileEntry[];
  treeTruncated: boolean;
  latestRun?: LatestRun | null;
  workflowTexts?: string[];
  activeWeeks?: number;
  now: Date;
};

export function buildSnapshot(input: SnapshotInput): RepoSnapshot {
  const { repo } = input;

  return {
    fullName: repo.full_name,
    isFork: repo.fork,
    isArchived: repo.archived,
    defaultBranch: repo.default_branch,
    pushedAt: repo.pushed_at === null ? null : new Date(repo.pushed_at),
    description: repo.description,
    topics: repo.topics,
    repoType: classifyRepoType(input.files),
    codeFileCount: countCodeFiles(input.files),
    treeTruncated: input.treeTruncated,
    files: compactFiles(input.files),
    ...(input.latestRun === undefined ? {} : { latestRun: input.latestRun }),
    ...(input.workflowTexts === undefined ? {} : { workflowTexts: input.workflowTexts }),
    ...(input.activeWeeks === undefined ? {} : { activeWeeks: input.activeWeeks }),
    now: input.now,
  };
}

// How many different weeks of the last 26 have at least one commit.
export function countActiveWeeks(dates: Date[], now: Date): number {
  const weeks = new Set<number>();

  for (const date of dates) {
    const weeksAgo = Math.floor((now.getTime() - date.getTime()) / WEEK_MS);

    if (weeksAgo >= 0 && weeksAgo < ACTIVITY_WINDOW_WEEKS) {
      weeks.add(weeksAgo);
    }
  }

  return weeks.size;
}
