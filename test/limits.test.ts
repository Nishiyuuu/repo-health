import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHandlers, type GitHubApi } from '../src/analysis/pipeline.js';
import { createAnalysis, getAnalysis, upsertAccount } from '../src/db/analyses.js';
import { RateLimitError } from '../src/github/errors.js';
import type { Repo, Tree } from '../src/github/schema.js';
import { enqueue } from '../src/queue/queue.js';
import { Worker } from '../src/worker/worker.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

const START = new Date('2026-12-04T10:00:00Z');
const HOUR_MS = 3_600_000;

const TREE: Tree = {
  truncated: false,
  tree: [
    { path: 'README.md', type: 'blob', size: 2000 },
    { path: 'src/index.ts', type: 'blob', size: 100 },
    { path: 'test/index.test.ts', type: 'blob', size: 100 },
    { path: '.github/workflows/ci.yml', type: 'blob', size: 100 },
  ],
};

function repos(count: number): Repo[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `repo-${index}`,
    full_name: `octocat/repo-${index}`,
    fork: false,
    archived: false,
    default_branch: 'main',
    // The higher the index, the older the repository.
    pushed_at: new Date(START.getTime() - index * 86_400_000).toISOString(),
    description: 'A repository',
    topics: [],
    language: 'TypeScript',
    size: 10,
  }));
}

// A GitHub with a budget per hour, the way the real one behaves: every request spends one,
// and with nothing left it answers with the time of the next reset.
class MeteredGitHub implements GitHubApi {
  spent = 0;
  spentPerWindow = new Map<number, number>();
  trees = 0;

  constructor(
    private readonly all: Repo[],
    private readonly budget: number,
    private readonly now: () => Date,
  ) {}

  private spend(): void {
    const window = Math.floor((this.now().getTime() - START.getTime()) / HOUR_MS);
    const used = this.spentPerWindow.get(window) ?? 0;

    if (used >= this.budget) {
      throw new RateLimitError((START.getTime() + (window + 1) * HOUR_MS) / 1000);
    }

    this.spentPerWindow.set(window, used + 1);
    this.spent += 1;
  }

  async listRepos() {
    this.spend();

    return this.all;
  }

  async getTree() {
    this.spend();
    this.trees += 1;

    return TREE;
  }

  async getPartialTree() {
    this.spend();

    return TREE;
  }

  async getLatestRun() {
    this.spend();

    return {
      status: 'completed',
      conclusion: 'success',
      head_branch: 'main',
      created_at: '2026-12-01T10:00:00Z',
    };
  }

  async getFileText() {
    this.spend();

    return 'steps:\n  - run: npm test\n';
  }

  async getCommitDates() {
    this.spend();

    return [new Date('2026-12-02T10:00:00Z')];
  }
}

describe.skipIf(databaseUrl === undefined)('limits and large accounts', () => {
  let testDb: TestDb;
  let clock: Date;
  let counter = 0;

  beforeAll(async () => {
    testDb = await createTestDb();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  async function run(github: GitHubApi, maxHours: number) {
    counter += 1;
    clock = START;
    const account = await upsertAccount(testDb.db, `octocat${counter}`);
    const analysis = await createAnalysis(testDb.db, {
      accountId: account.id,
      rulesetVersion: 'v1',
    });
    await enqueue(testDb.db, { analysisId: analysis.id, kind: 'list_repos', runAfter: START });

    const worker = new Worker({
      db: testDb.db,
      handlers: createHandlers({ db: testDb.db, github, now: () => clock }),
      now: () => clock,
      retryDelayMs: () => 1000,
    });
    const statuses = new Set<string>();

    for (let step = 0; step < 5000; step++) {
      const worked = await worker.runOnce();
      const current = await getAnalysis(testDb.db, analysis.id);
      const status = current?.status ?? 'missing';

      statuses.add(status);

      // Told to wait for the reset: the clock goes there at once.
      if (
        status === 'waiting_rate_limit' &&
        current?.resumeAt != null &&
        current.resumeAt > clock
      ) {
        clock = new Date(current.resumeAt.getTime() + 1000);
      }

      if (!worked && (status === 'done' || status === 'failed')) {
        break;
      }

      if (!worked) {
        // Nothing is due yet: let the clock jump to the next job instead of ticking along.
        const next = await testDb.db.query<{ at: Date | null }>(
          `SELECT min(run_after) AS at FROM jobs WHERE state = 'queued'`,
        );
        const at = next.rows[0]?.at;

        clock =
          at !== null && at !== undefined && at > clock ? at : new Date(clock.getTime() + 1000);
      }

      expect(clock.getTime() - START.getTime()).toBeLessThan(maxHours * HOUR_MS);
    }

    return { analysisId: analysis.id, statuses };
  }

  it('scores the newest 30 of 300 repositories and marks the rest as not analysed', async () => {
    const github = new MeteredGitHub(repos(300), 5000, () => clock);
    const { analysisId } = await run(github, 1);

    const analysis = await getAnalysis(testDb.db, analysisId);
    const skipped = await testDb.db.query<{ full_name: string }>(
      `SELECT full_name FROM repo_snapshots WHERE analysis_id = $1 AND skipped_reason = 'limit'`,
      [analysisId],
    );

    expect(analysis?.status).toBe('done');
    expect(analysis?.reposTotal).toBe(300);
    expect(analysis?.reposAnalyzed).toBe(30);
    expect(skipped.rows).toHaveLength(270);
    expect(skipped.rows.map((row) => row.full_name)).not.toContain('octocat/repo-0');
    // One file tree per analysed repository, never one per repository of the account.
    expect(github.trees).toBe(30);
    expect(github.spent).toBeLessThan(1 + 30 * 5);
  }, 30_000);

  it('survives running out of budget several times and never goes over it', async () => {
    const github = new MeteredGitHub(repos(30), 40, () => clock);
    const { analysisId, statuses } = await run(github, 12);

    const analysis = await getAnalysis(testDb.db, analysisId);

    expect(analysis?.status).toBe('done');
    expect(analysis?.reposAnalyzed).toBe(30);
    expect(statuses.has('waiting_rate_limit')).toBe(true);
    // More than one window was needed, and none of them was overspent.
    expect(github.spentPerWindow.size).toBeGreaterThan(1);
    expect(Math.max(...github.spentPerWindow.values())).toBeLessThanOrEqual(40);

    const scored = await testDb.db.query(
      'SELECT 1 FROM repo_snapshots WHERE analysis_id = $1 AND score IS NOT NULL',
      [analysisId],
    );

    expect(scored.rows).toHaveLength(30);
  }, 30_000);
});
