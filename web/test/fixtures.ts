import type { Methodology, RepoDetail, RepoView, Summary } from '../src/api.js';

export function summary(overrides: Partial<Summary> = {}): Summary {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    login: 'octocat',
    status: 'done',
    rulesetVersion: 'v1',
    stale: false,
    includeForks: false,
    profileScore: 72.4,
    reposTotal: 5,
    reposAnalyzed: 3,
    resumeAt: null,
    errorCode: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    finishedAt: '2026-12-01T10:01:00.000Z',
    progress: { finished: 3, planned: 3 },
    skipped: { fork: 1, archived: 1 },
    categories: [
      { category: 'documentation', score: 90 },
      { category: 'ci', score: 50 },
      { category: 'tests', score: 30 },
      { category: 'activity', score: 80 },
      { category: 'hygiene', score: null },
    ],
    fixes: [
      {
        ruleId: 'TEST-1',
        title: 'Add automated tests',
        advice: 'Create a tests folder and run it in CI.',
        repos: ['octocat/a', 'octocat/b', 'octocat/c', 'octocat/d', 'octocat/e', 'octocat/f'],
        gain: 6.54,
        effort: 3,
        priority: 2.1,
      },
    ],
    ...overrides,
  };
}

export function repo(overrides: Partial<RepoView> = {}): RepoView {
  return {
    id: 1,
    fullName: 'octocat/alpha',
    description: 'First repository',
    language: 'TypeScript',
    topics: [],
    isFork: false,
    isArchived: false,
    pushedAt: '2026-11-20T08:00:00.000Z',
    repoType: 'code',
    treeTruncated: false,
    score: 80,
    skippedReason: null,
    ...overrides,
  };
}

export const REPOS: RepoView[] = [
  repo({ id: 1, fullName: 'octocat/alpha', score: 80, language: 'TypeScript' }),
  repo({
    id: 2,
    fullName: 'octocat/beta',
    score: 40,
    language: 'Go',
    description: null,
    pushedAt: '2026-12-01T08:00:00.000Z',
  }),
  repo({ id: 3, fullName: 'octocat/notes', score: 65, repoType: 'docs', language: null }),
  repo({
    id: 4,
    fullName: 'octocat/forked',
    score: null,
    isFork: true,
    skippedReason: 'fork',
    repoType: null,
  }),
];

export function repoDetail(overrides: Partial<RepoDetail> = {}): RepoDetail {
  return {
    ...repo(),
    rules: [
      {
        ruleId: 'DOC-1',
        title: 'README present',
        category: 'documentation',
        effort: 1,
        applicable: true,
        points: 5,
        maxPoints: 5,
        evidence: 'README.md found in the repository root.',
        advice: null,
      },
      {
        ruleId: 'TEST-1',
        title: 'Has tests',
        category: 'tests',
        effort: 3,
        applicable: true,
        points: 0,
        maxPoints: 14,
        evidence: 'No test files or folders found.',
        advice: 'Add a test folder and run it in CI.',
      },
      {
        ruleId: 'CI-2',
        title: 'CI runs tests',
        category: 'ci',
        effort: 1,
        applicable: false,
        points: 0,
        maxPoints: 0,
        evidence: 'Skipped because there is no CI.',
        advice: null,
      },
    ],
    ...overrides,
  };
}

export const METHODOLOGY: Methodology = {
  version: 'v1',
  categories: [
    { category: 'documentation', points: 30 },
    { category: 'tests', points: 40 },
  ],
  rules: [
    {
      id: 'DOC-1',
      title: 'README present',
      category: 'documentation',
      maxPoints: 5,
      effort: 1,
      method: 'Looks for a README file in the root.',
      limitation: 'It cannot tell whether the README is useful.',
    },
    {
      id: 'TEST-1',
      title: 'Has tests',
      category: 'tests',
      maxPoints: 14,
      effort: 3,
      method: 'Looks for test folders and test file names.',
      limitation: 'A tests folder does not prove the tests are good.',
    },
  ],
  principles: ['Every point has a rule.'],
  limitations: ['This is a heuristic.'],
};
