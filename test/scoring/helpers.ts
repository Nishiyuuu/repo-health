import type { FileEntry, RepoSnapshot } from '../../src/scoring/types.js';

export const NOW = new Date('2026-12-04T12:00:00Z');

export function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
}

export function files(...paths: (string | FileEntry)[]): FileEntry[] {
  return paths.map((entry) => (typeof entry === 'string' ? { path: entry } : entry));
}

export function snapshot(overrides: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return {
    fullName: 'octocat/hello',
    isFork: false,
    isArchived: false,
    defaultBranch: 'main',
    pushedAt: daysAgo(10),
    description: 'A repo',
    topics: ['demo'],
    repoType: 'code',
    codeFileCount: 5,
    treeTruncated: false,
    files: [],
    now: NOW,
    ...overrides,
  };
}
