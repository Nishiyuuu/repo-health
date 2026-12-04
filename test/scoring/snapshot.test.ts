import { describe, expect, it } from 'vitest';
import type { Repo } from '../../src/github/schema.js';
import { buildSnapshot, countActiveWeeks } from '../../src/scoring/snapshot.js';
import { NOW, daysAgo } from './helpers.js';

const REPO: Repo = {
  name: 'hello',
  full_name: 'octocat/hello',
  fork: false,
  archived: false,
  default_branch: 'main',
  pushed_at: '2026-12-01T10:00:00Z',
  description: 'Hello',
  topics: ['demo'],
  language: 'TypeScript',
  size: 100,
};

describe('buildSnapshot', () => {
  const files = [
    { path: 'README.md', size: 900 },
    { path: 'src/a.ts' },
    { path: 'src/b.ts' },
    { path: 'docs/guide.md' },
  ];

  it('takes the repository fields', () => {
    const snapshot = buildSnapshot({ repo: REPO, files, treeTruncated: false, now: NOW });

    expect(snapshot).toMatchObject({
      fullName: 'octocat/hello',
      isFork: false,
      isArchived: false,
      defaultBranch: 'main',
      description: 'Hello',
      topics: ['demo'],
      treeTruncated: false,
    });
    expect(snapshot.pushedAt).toEqual(new Date('2026-12-01T10:00:00Z'));
  });

  it('detects the type and counts code files from the full tree', () => {
    const snapshot = buildSnapshot({ repo: REPO, files, treeTruncated: false, now: NOW });

    expect(snapshot.repoType).toBe('code');
    expect(snapshot.codeFileCount).toBe(2);
  });

  it('keeps only the files the rules need', () => {
    const snapshot = buildSnapshot({ repo: REPO, files, treeTruncated: false, now: NOW });

    expect(snapshot.files).toEqual([{ path: 'README.md', size: 900 }]);
  });

  it('keeps unknown extras unset instead of making them up', () => {
    const snapshot = buildSnapshot({ repo: REPO, files, treeTruncated: false, now: NOW });

    expect('latestRun' in snapshot).toBe(false);
    expect('workflowTexts' in snapshot).toBe(false);
    expect('activeWeeks' in snapshot).toBe(false);
  });

  it('passes the extras on, including a missing run', () => {
    const snapshot = buildSnapshot({
      repo: REPO,
      files,
      treeTruncated: true,
      latestRun: null,
      workflowTexts: ['run: npm test'],
      activeWeeks: 4,
      now: NOW,
    });

    expect(snapshot.latestRun).toBeNull();
    expect(snapshot.workflowTexts).toEqual(['run: npm test']);
    expect(snapshot.activeWeeks).toBe(4);
    expect(snapshot.treeTruncated).toBe(true);
  });

  it('handles a repository that was never pushed', () => {
    const snapshot = buildSnapshot({
      repo: { ...REPO, pushed_at: null },
      files: [],
      treeTruncated: false,
      now: NOW,
    });

    expect(snapshot.pushedAt).toBeNull();
  });
});

describe('countActiveWeeks', () => {
  it('counts different weeks, not commits', () => {
    expect(countActiveWeeks([daysAgo(1), daysAgo(2), daysAgo(3)], NOW)).toBe(1);
  });

  it('counts commits in separate weeks', () => {
    expect(countActiveWeeks([daysAgo(1), daysAgo(8), daysAgo(15), daysAgo(16)], NOW)).toBe(3);
  });

  it('ignores commits older than 26 weeks', () => {
    expect(countActiveWeeks([daysAgo(26 * 7 - 1), daysAgo(26 * 7), daysAgo(400)], NOW)).toBe(1);
  });

  it('ignores commits dated in the future', () => {
    expect(countActiveWeeks([daysAgo(-3)], NOW)).toBe(0);
  });

  it('is zero without commits', () => {
    expect(countActiveWeeks([], NOW)).toBe(0);
  });
});
