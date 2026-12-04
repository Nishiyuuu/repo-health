import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handleListRepos, createHandlers, type GitHubApi } from '../src/analysis/pipeline.js';
import { createAnalysis, getAnalysis, upsertAccount } from '../src/db/analyses.js';
import { GitHubApiError, NotFoundError, RateLimitError } from '../src/github/errors.js';
import type { Repo, Tree } from '../src/github/schema.js';
import { enqueue } from '../src/queue/queue.js';
import { Worker } from '../src/worker/worker.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

const START = new Date('2026-12-04T10:00:00Z');

function repo(name: string, extra: Partial<Repo> = {}): Repo {
  return {
    name,
    full_name: `octocat/${name}`,
    fork: false,
    archived: false,
    default_branch: 'main',
    pushed_at: '2026-12-01T10:00:00Z',
    description: `The ${name} repo`,
    topics: ['demo'],
    language: 'TypeScript',
    size: 10,
    ...extra,
  };
}

const GOOD_TREE: Tree = {
  truncated: false,
  tree: [
    { path: 'README.md', type: 'blob', size: 2000 },
    { path: 'LICENSE', type: 'blob', size: 1000 },
    { path: '.gitignore', type: 'blob', size: 10 },
    { path: 'package.json', type: 'blob', size: 100 },
    { path: 'package-lock.json', type: 'blob', size: 1000 },
    { path: 'src/index.ts', type: 'blob', size: 100 },
    { path: 'test/index.test.ts', type: 'blob', size: 100 },
    { path: '.github/workflows/ci.yml', type: 'blob', size: 100 },
  ],
};

const BARE_TREE: Tree = { truncated: false, tree: [{ path: 'main.py', type: 'blob', size: 50 }] };

type FakeData = {
  repos: Repo[];
  trees: Record<string, Tree | Error>;
  failListRepos?: Error;
};

function fakeGitHub(data: FakeData) {
  const calls: string[] = [];

  const api: GitHubApi = {
    async listRepos() {
      calls.push('listRepos');

      if (data.failListRepos !== undefined) {
        throw data.failListRepos;
      }

      return data.repos;
    },
    async getTree(owner, name) {
      calls.push(`getTree ${owner}/${name}`);
      const tree = data.trees[`${owner}/${name}`];

      if (tree === undefined) {
        throw new NotFoundError(`/repos/${owner}/${name}`);
      }

      if (tree instanceof Error) {
        throw tree;
      }

      return tree;
    },
    async getPartialTree(owner, name) {
      calls.push(`getPartialTree ${owner}/${name}`);

      return { truncated: true, tree: [{ path: 'README.md', type: 'blob', size: 900 }] };
    },
    async getLatestRun() {
      calls.push('getLatestRun');

      return {
        status: 'completed',
        conclusion: 'success',
        head_branch: 'main',
        created_at: '2026-12-01T10:00:00Z',
      };
    },
    async getFileText() {
      calls.push('getFileText');

      return 'steps:\n  - run: npm test\n';
    },
    async getCommitDates() {
      calls.push('getCommitDates');

      return [new Date('2026-12-02T10:00:00Z'), new Date('2026-11-20T10:00:00Z')];
    },
  };

  return { api, calls };
}

describe.skipIf(databaseUrl === undefined)('analysis pipeline', () => {
  let testDb: TestDb;
  let clock: Date;
  let counter = 0;

  beforeAll(async () => {
    testDb = await createTestDb();
  });

  beforeEach(() => {
    clock = START;
  });

  afterAll(async () => {
    await testDb.drop();
  });

  async function startAnalysis(options: { maxRepos?: number; includeForks?: boolean } = {}) {
    counter += 1;
    const account = await upsertAccount(testDb.db, `octocat${counter}`);
    const analysis = await createAnalysis(testDb.db, {
      accountId: account.id,
      rulesetVersion: 'v1',
      ...options,
    });
    await enqueue(testDb.db, { analysisId: analysis.id, kind: 'list_repos', runAfter: START });

    return analysis.id;
  }

  function makeWorker(data: FakeData) {
    const { api, calls } = fakeGitHub(data);
    const deps = { db: testDb.db, github: api, now: () => clock };
    const worker = new Worker({
      db: testDb.db,
      handlers: createHandlers(deps),
      now: () => clock,
      retryDelayMs: () => 1000,
    });

    return { worker, calls };
  }

  async function runUntilSettled(worker: Worker, analysisId: string): Promise<void> {
    for (let i = 0; i < 200; i++) {
      const worked = await worker.runOnce();
      const status = (await getAnalysis(testDb.db, analysisId))?.status;

      if (!worked && (status === 'done' || status === 'failed')) {
        return;
      }

      if (!worked) {
        clock = new Date(clock.getTime() + 3000);
      }
    }

    throw new Error('the analysis did not settle');
  }

  async function snapshots(analysisId: string) {
    const result = await testDb.db.query<{
      full_name: string;
      score: string | null;
      skipped_reason: string | null;
      repo_type: string | null;
    }>(
      'SELECT full_name, score, skipped_reason, repo_type FROM repo_snapshots WHERE analysis_id = $1 ORDER BY full_name',
      [analysisId],
    );

    return result.rows;
  }

  it('analyses a user from start to finish', async () => {
    const analysisId = await startAnalysis();
    const { worker } = makeWorker({
      repos: [repo('good'), repo('bare')],
      trees: { 'octocat/good': GOOD_TREE, 'octocat/bare': BARE_TREE },
    });

    await runUntilSettled(worker, analysisId);

    const analysis = await getAnalysis(testDb.db, analysisId);
    expect(analysis?.status).toBe('done');
    expect(analysis?.reposTotal).toBe(2);
    expect(analysis?.reposAnalyzed).toBe(2);
    expect(analysis?.profileScore).toBeGreaterThan(0);
    expect(analysis?.profileScore).toBeLessThan(100);
    expect(analysis?.finishedAt).not.toBeNull();

    const rows = await snapshots(analysisId);
    expect(rows.map((row) => row.full_name)).toEqual(['octocat/bare', 'octocat/good']);
    expect(Number(rows[1]?.score)).toBeGreaterThan(85);
    expect(Number(rows[0]?.score)).toBeLessThan(Number(rows[1]?.score));
  });

  it('stores every rule result with evidence', async () => {
    const analysisId = await startAnalysis();
    const { worker } = makeWorker({ repos: [repo('good')], trees: { 'octocat/good': GOOD_TREE } });

    await runUntilSettled(worker, analysisId);

    const results = await testDb.db.query<{ rule_id: string; evidence: string; points: string }>(
      `SELECT r.rule_id, r.evidence, r.points FROM rule_results r
       JOIN repo_snapshots s ON s.id = r.snapshot_id WHERE s.analysis_id = $1`,
      [analysisId],
    );

    expect(results.rows.length).toBe(15);
    expect(results.rows.every((row) => row.evidence !== '')).toBe(true);
    expect(results.rows.find((row) => row.rule_id === 'TEST-2')?.points).toBe('6.00');
  });

  it('leaves out forks and archived repositories and marks the reason', async () => {
    const analysisId = await startAnalysis();
    const { worker, calls } = makeWorker({
      repos: [repo('mine'), repo('forked', { fork: true }), repo('old', { archived: true })],
      trees: { 'octocat/mine': GOOD_TREE },
    });

    await runUntilSettled(worker, analysisId);

    const rows = await snapshots(analysisId);
    expect(rows.find((row) => row.full_name === 'octocat/forked')?.skipped_reason).toBe('fork');
    expect(rows.find((row) => row.full_name === 'octocat/old')?.skipped_reason).toBe('archived');
    expect(rows.find((row) => row.full_name === 'octocat/mine')?.skipped_reason).toBeNull();
    expect(calls.filter((call) => call.startsWith('getTree'))).toEqual(['getTree octocat/mine']);
  });

  it('includes forks when asked', async () => {
    const analysisId = await startAnalysis({ includeForks: true });
    const { worker } = makeWorker({
      repos: [repo('forked', { fork: true })],
      trees: { 'octocat/forked': GOOD_TREE },
    });

    await runUntilSettled(worker, analysisId);

    expect((await snapshots(analysisId))[0]?.skipped_reason).toBeNull();
  });

  it('analyses only the newest repositories up to the limit', async () => {
    const analysisId = await startAnalysis({ maxRepos: 2 });
    const { worker } = makeWorker({
      repos: [
        repo('oldest', { pushed_at: '2025-01-01T00:00:00Z' }),
        repo('newest', { pushed_at: '2026-12-03T00:00:00Z' }),
        repo('middle', { pushed_at: '2026-06-01T00:00:00Z' }),
      ],
      trees: {
        'octocat/newest': GOOD_TREE,
        'octocat/middle': BARE_TREE,
        'octocat/oldest': BARE_TREE,
      },
    });

    await runUntilSettled(worker, analysisId);

    const rows = await snapshots(analysisId);
    expect(rows.find((row) => row.full_name === 'octocat/oldest')?.skipped_reason).toBe('limit');
    expect(rows.filter((row) => row.skipped_reason === null)).toHaveLength(2);
    const analysis = await getAnalysis(testDb.db, analysisId);
    expect(analysis?.reposTotal).toBe(3);
    expect(analysis?.reposAnalyzed).toBe(2);
  });

  it('uses the partial tree when GitHub cut the tree short', async () => {
    const analysisId = await startAnalysis();
    const { worker, calls } = makeWorker({
      repos: [repo('huge')],
      trees: { 'octocat/huge': { truncated: true, tree: [] } },
    });

    await runUntilSettled(worker, analysisId);

    expect(calls).toContain('getPartialTree octocat/huge');
    const row = await testDb.db.query<{ tree_truncated: boolean }>(
      'SELECT tree_truncated FROM repo_snapshots WHERE analysis_id = $1',
      [analysisId],
    );
    expect(row.rows[0]?.tree_truncated).toBe(true);
  });

  it('marks a repository that disappeared and carries on with the rest', async () => {
    const analysisId = await startAnalysis();
    const { worker } = makeWorker({
      repos: [repo('gone'), repo('here')],
      trees: { 'octocat/here': GOOD_TREE },
    });

    await runUntilSettled(worker, analysisId);

    const rows = await snapshots(analysisId);
    expect(rows.find((row) => row.full_name === 'octocat/gone')?.skipped_reason).toBe('not_found');
    expect((await getAnalysis(testDb.db, analysisId))?.status).toBe('done');
  });

  it('marks an empty repository', async () => {
    const analysisId = await startAnalysis();
    const { worker } = makeWorker({
      repos: [repo('empty')],
      trees: { 'octocat/empty': new GitHubApiError(409, 'Git Repository is empty.') },
    });

    await runUntilSettled(worker, analysisId);

    expect((await snapshots(analysisId))[0]?.skipped_reason).toBe('empty');
    expect((await getAnalysis(testDb.db, analysisId))?.profileScore).toBeNull();
  });

  it('retries a flaky repository and gives up after two attempts', async () => {
    const analysisId = await startAnalysis();
    const { worker } = makeWorker({
      repos: [repo('flaky')],
      trees: { 'octocat/flaky': new GitHubApiError(500, 'Server Error') },
    });

    await runUntilSettled(worker, analysisId);

    expect((await snapshots(analysisId))[0]?.skipped_reason).toBe('fetch_failed');
    expect((await getAnalysis(testDb.db, analysisId))?.status).toBe('done');
  });

  it('waits for the rate limit and then finishes', async () => {
    const analysisId = await startAnalysis();
    const resetSeconds = Math.floor(START.getTime() / 1000) + 600;
    let limited = true;
    const { api } = fakeGitHub({ repos: [repo('good')], trees: { 'octocat/good': GOOD_TREE } });
    const flaky: GitHubApi = {
      ...api,
      async getTree(owner, name, ref) {
        if (limited) {
          limited = false;
          throw new RateLimitError(resetSeconds);
        }

        return api.getTree(owner, name, ref);
      },
    };
    const worker = new Worker({
      db: testDb.db,
      handlers: createHandlers({ db: testDb.db, github: flaky, now: () => clock }),
      now: () => clock,
    });

    for (let i = 0; i < 6; i++) {
      await worker.runOnce();
    }

    const waiting = await getAnalysis(testDb.db, analysisId);
    expect(waiting?.status).toBe('waiting_rate_limit');
    expect(waiting?.resumeAt).toEqual(new Date(resetSeconds * 1000));

    clock = new Date(resetSeconds * 1000 + 1000);
    await runUntilSettled(worker, analysisId);

    expect((await getAnalysis(testDb.db, analysisId))?.status).toBe('done');
  });

  it('fails the analysis when the list of repositories cannot be read', async () => {
    const analysisId = await startAnalysis();
    const { worker } = makeWorker({
      repos: [],
      trees: {},
      failListRepos: new GitHubApiError(500, 'Server Error'),
    });

    await runUntilSettled(worker, analysisId);

    const analysis = await getAnalysis(testDb.db, analysisId);
    expect(analysis?.status).toBe('failed');
    expect(analysis?.errorCode).toBe('GitHubApiError');
  });

  it('does not enqueue anything twice when list_repos is rerun after a crash', async () => {
    const analysisId = await startAnalysis();
    const { api } = fakeGitHub({ repos: [repo('good')], trees: { 'octocat/good': GOOD_TREE } });
    const job = { id: 1, analysisId, kind: 'list_repos' as const, payload: {}, attempts: 1 };
    const deps = { db: testDb.db, github: api, now: () => clock };

    await handleListRepos(deps, job);

    const jobs = await testDb.db.query<{ kind: string }>(
      `SELECT kind FROM jobs WHERE analysis_id = $1 AND kind <> 'list_repos' ORDER BY kind`,
      [analysisId],
    );
    expect(jobs.rows.map((row) => row.kind)).toEqual(['analyze_repo', 'finalize']);
  });
});
