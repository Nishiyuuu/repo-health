import { createAnalysis, setAnalysisStatus, upsertAccount } from '../../src/db/analyses.js';
import { evaluateRepo } from '../../src/scoring/score.js';
import { files, snapshot } from '../scoring/helpers.js';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppDeps } from '../../src/api/app.js';
import { NotFoundError } from '../../src/github/errors.js';
import type { Db } from '../../src/db/pool.js';

export const FRONTEND = 'http://localhost:5173';

export type FakeGitHub = AppDeps['github'] & {
  lookups: string[];
  known: Record<string, number>;
  fail: Error | null;
  // Repositories that exist, as "owner/name" in lower case.
  existingRepos: Set<string>;
  repoChecks: string[];
};

export function fakeGitHub(knownUsers: Record<string, number> = { octocat: 583231 }): FakeGitHub {
  const lookups: string[] = [];
  const fake: FakeGitHub = {
    lookups,
    known: knownUsers,
    fail: null,
    existingRepos: new Set<string>(),
    repoChecks: [],
    async repoExists(owner: string, name: string) {
      fake.repoChecks.push(`${owner}/${name}`);

      if (fake.fail !== null) {
        throw fake.fail;
      }

      return fake.existingRepos.has(`${owner}/${name}`.toLowerCase());
    },
    async getUser(login: string) {
      lookups.push(login);

      if (fake.fail !== null) {
        throw fake.fail;
      }

      const id = fake.known[login.toLowerCase()];

      if (id === undefined) {
        throw new NotFoundError(`/users/${login}`);
      }

      return { login, id };
    },
  };

  return fake;
}

export async function makeApp(
  db: Db,
  overrides: Partial<AppDeps> = {},
): Promise<{ app: FastifyInstance; github: FakeGitHub }> {
  const github = fakeGitHub();
  const app = await buildApp({
    db,
    github,
    config: { frontendOrigin: FRONTEND, trustProxy: false, cacheTtlHours: 6 },
    ...overrides,
  });

  return { app, github };
}

export type SeedRepo = {
  fullName: string;
  paths?: string[];
  codeFileCount?: number;
  skippedReason?: string;
};

export async function seedAnalysis(
  db: Db,
  login: string,
  repos: SeedRepo[],
  options: { done?: boolean; includeForks?: boolean } = {},
): Promise<{ analysisId: string; snapshotIds: Record<string, number> }> {
  const account = await upsertAccount(db, login, 1);
  const analysis = await createAnalysis(db, {
    accountId: account.id,
    rulesetVersion: 'v1',
    includeForks: options.includeForks ?? false,
  });
  const snapshotIds: Record<string, number> = {};

  for (const repo of repos) {
    const codeFileCount = repo.codeFileCount ?? 3;
    const { score, results } = evaluateRepo(
      snapshot({ fullName: repo.fullName, files: files(...(repo.paths ?? [])), codeFileCount }),
    );
    const saved = await db.query<{ id: string }>(
      `INSERT INTO repo_snapshots
         (analysis_id, full_name, is_fork, is_archived, default_branch, repo_type, paths, score,
          skipped_reason, code_files, pushed_at)
       VALUES ($1, $2, false, false, 'main', $3, '[]'::jsonb, $4, $5, $6, now())
       RETURNING id`,
      [
        analysis.id,
        repo.fullName,
        repo.skippedReason === undefined ? 'code' : null,
        repo.skippedReason === undefined ? score : null,
        repo.skippedReason ?? null,
        codeFileCount,
      ],
    );
    const id = Number(saved.rows[0]?.id);
    snapshotIds[repo.fullName] = id;

    if (repo.skippedReason === undefined) {
      for (const result of results) {
        await db.query(
          `INSERT INTO rule_results (snapshot_id, rule_id, applicable, points, max_points, evidence, advice)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            id,
            result.ruleId,
            result.applicable,
            result.points,
            result.maxPoints,
            result.evidence,
            result.advice,
          ],
        );
      }
    }
  }

  if (options.done ?? true) {
    await db.query(
      'UPDATE analyses SET profile_score = 55.5, repos_total = $2, repos_analyzed = $3 WHERE id = $1',
      [analysis.id, repos.length, repos.filter((repo) => repo.skippedReason === undefined).length],
    );
    await setAnalysisStatus(db, analysis.id, 'done', { finished: true });
  }

  return { analysisId: analysis.id, snapshotIds };
}
