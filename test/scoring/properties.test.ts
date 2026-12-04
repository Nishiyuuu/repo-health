import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluateRepo, normalize } from '../../src/scoring/score.js';
import type { RepoSnapshot, RepoType, RuleResult } from '../../src/scoring/types.js';
import { NOW, snapshot } from './helpers.js';

const INTERESTING_PATHS = [
  'README.md',
  'LICENSE',
  '.gitignore',
  'package.json',
  'package-lock.json',
  'Cargo.toml',
  '.env',
  '.env.example',
  'id_rsa',
  'node_modules/x/index.js',
  'dist/app.js',
  '.github/workflows/ci.yml',
  '.github/ISSUE_TEMPLATE/bug.md',
  'CONTRIBUTING.md',
  'test/app.test.ts',
  'src/index.ts',
  'docs/guide.md',
];

const fileArb = fc.record({
  path: fc.oneof(fc.constantFrom(...INTERESTING_PATHS), fc.string({ maxLength: 20 })),
  size: fc.option(fc.integer({ min: 0, max: 100_000 }), { nil: undefined }),
});

const snapshotArb: fc.Arbitrary<RepoSnapshot> = fc
  .record({
    isArchived: fc.boolean(),
    pushedDaysAgo: fc.option(fc.integer({ min: -5, max: 4000 }), { nil: null }),
    description: fc.option(fc.string({ maxLength: 30 }), { nil: null }),
    topics: fc.array(fc.string({ minLength: 1, maxLength: 8 }), { maxLength: 4 }),
    repoType: fc.constantFrom<RepoType>('code', 'docs', 'config'),
    files: fc.array(fileArb, { maxLength: 30 }),
    latestRun: fc.constantFrom(
      undefined,
      null,
      { status: 'completed', conclusion: 'success' },
      { status: 'completed', conclusion: 'failure' },
      { status: 'in_progress', conclusion: null },
    ),
    workflowTexts: fc.option(
      fc.array(fc.constantFrom('run: npm test', 'run: echo hi'), { maxLength: 2 }),
      {
        nil: undefined,
      },
    ),
    activeWeeks: fc.option(fc.integer({ min: 0, max: 26 }), { nil: undefined }),
  })
  .map(({ pushedDaysAgo, ...rest }) =>
    snapshot({
      ...rest,
      pushedAt:
        pushedDaysAgo === null ? null : new Date(NOW.getTime() - pushedDaysAgo * 86_400_000),
    }),
  );

function scoreOf(repo: RepoSnapshot): number {
  return evaluateRepo(repo).score ?? 100;
}

describe('score properties', () => {
  it('is always between 0 and 100', () => {
    fc.assert(
      fc.property(snapshotArb, (repo) => {
        const { score } = evaluateRepo(repo);

        expect(score === null || (score >= 0 && score <= 100)).toBe(true);
      }),
    );
  });

  it('never gives a rule more than its maximum or less than zero', () => {
    fc.assert(
      fc.property(snapshotArb, (repo) => {
        for (const result of evaluateRepo(repo).results) {
          expect(result.points).toBeGreaterThanOrEqual(0);
          expect(result.points).toBeLessThanOrEqual(result.maxPoints);
        }
      }),
    );
  });

  it('is the same for the same input', () => {
    fc.assert(
      fc.property(snapshotArb, (repo) => {
        expect(evaluateRepo(repo)).toEqual(evaluateRepo(repo));
      }),
    );
  });

  it('does not drop when a real README is added', () => {
    fc.assert(
      fc.property(snapshotArb, (repo) => {
        const without = {
          ...repo,
          files: repo.files.filter((file) => !/^readme/i.test(file.path)),
        };
        const withReadme = {
          ...without,
          files: [...without.files, { path: 'README.md', size: 1000 }],
        };

        expect(scoreOf(withReadme)).toBeGreaterThanOrEqual(scoreOf(without));
      }),
    );
  });

  it('does not drop when a LICENSE is added', () => {
    fc.assert(
      fc.property(snapshotArb, (repo) => {
        const without = {
          ...repo,
          files: repo.files.filter((file) => !/^licen[sc]e|^copying/i.test(file.path)),
        };
        const withLicense = { ...without, files: [...without.files, { path: 'LICENSE' }] };

        expect(scoreOf(withLicense)).toBeGreaterThanOrEqual(scoreOf(without));
      }),
    );
  });

  it('does not drop when the last push is more recent', () => {
    fc.assert(
      fc.property(
        snapshotArb,
        fc.integer({ min: 0, max: 2000 }),
        fc.integer({ min: 0, max: 2000 }),
        (repo, a, b) => {
          const older = {
            ...repo,
            pushedAt: new Date(NOW.getTime() - Math.max(a, b) * 86_400_000),
          };
          const newer = {
            ...repo,
            pushedAt: new Date(NOW.getTime() - Math.min(a, b) * 86_400_000),
          };

          expect(scoreOf(newer)).toBeGreaterThanOrEqual(scoreOf(older));
        },
      ),
    );
  });

  it('does not drop when a committed .env is removed', () => {
    fc.assert(
      fc.property(snapshotArb, (repo) => {
        const dirty = { ...repo, files: [...repo.files, { path: '.env' }] };
        const clean = { ...repo, files: repo.files.filter((file) => file.path !== '.env') };

        expect(scoreOf(clean)).toBeGreaterThanOrEqual(scoreOf(dirty));
      }),
    );
  });
});

describe('normalize properties', () => {
  const resultArb: fc.Arbitrary<RuleResult> = fc
    .record({
      applicable: fc.boolean(),
      maxPoints: fc.integer({ min: 1, max: 20 }),
      share: fc.double({ min: 0, max: 1, noNaN: true }),
    })
    .map(({ applicable, maxPoints, share }) => ({
      ruleId: 'X',
      applicable,
      points: applicable ? share * maxPoints : 0,
      maxPoints,
      evidence: '',
      advice: null,
    }));

  it('is a number from 0 to 100 or null when nothing applies', () => {
    fc.assert(
      fc.property(fc.array(resultArb, { maxLength: 15 }), (results) => {
        const value = normalize(results);

        if (results.some((r) => r.applicable)) {
          expect(value).not.toBeNull();
          expect(value ?? -1).toBeGreaterThanOrEqual(0);
          expect(value ?? 101).toBeLessThanOrEqual(100);
        } else {
          expect(value).toBeNull();
        }
      }),
    );
  });

  it('is 100 when every applicable rule has full points, whatever else is skipped', () => {
    fc.assert(
      fc.property(fc.array(resultArb, { minLength: 1, maxLength: 15 }), (results) => {
        fc.pre(results.some((r) => r.applicable));
        const perfect = results.map((r) => ({ ...r, points: r.applicable ? r.maxPoints : 0 }));

        expect(normalize(perfect)).toBe(100);
      }),
    );
  });

  it('does not depend on the order of the results', () => {
    fc.assert(
      fc.property(fc.array(resultArb, { maxLength: 15 }), (results) => {
        expect(normalize([...results].reverse())).toBeCloseTo(normalize(results) ?? 0, 1);
      }),
    );
  });
});
