import { describe, expect, it } from 'vitest';
import { RULES, categoryWeights, findRule } from '../../src/scoring/ruleset.js';
import { evaluateRepo, normalize, profileScore, repoWeight } from '../../src/scoring/score.js';
import type { Rule, RuleResult } from '../../src/scoring/types.js';
import { daysAgo, files, snapshot } from './helpers.js';

const result = (applicable: boolean, points: number, maxPoints: number): RuleResult => ({
  ruleId: 'X',
  applicable,
  points,
  maxPoints,
  evidence: '',
  advice: null,
});

describe('the ruleset', () => {
  it('adds up to exactly 100 points', () => {
    expect(RULES.reduce((sum, rule) => sum + rule.maxPoints, 0)).toBe(100);
  });

  it('uses each rule id once', () => {
    expect(new Set(RULES.map((rule) => rule.id)).size).toBe(RULES.length);
  });

  it('has the weights from the specification per category', () => {
    expect(categoryWeights()).toEqual({
      documentation: 25,
      ci: 20,
      tests: 20,
      activity: 20,
      hygiene: 15,
    });
  });

  it('finds a rule by id', () => {
    expect(findRule('DOC-1')?.title).toBe('README exists');
    expect(findRule('NOPE')).toBeUndefined();
  });
});

describe('normalize', () => {
  it('is a share of 100', () => {
    expect(normalize([result(true, 5, 10), result(true, 10, 10)])).toBe(75);
  });

  it('shares the weight of a rule that does not apply', () => {
    expect(normalize([result(true, 10, 10), result(false, 0, 90)])).toBe(100);
  });

  it('gives null when no rule applies', () => {
    expect(normalize([result(false, 0, 10)])).toBeNull();
    expect(normalize([])).toBeNull();
  });

  it('rounds to two decimals', () => {
    expect(normalize([result(true, 1, 3)])).toBe(33.33);
  });
});

describe('evaluateRepo', () => {
  const GOOD = snapshot({
    description: 'A project',
    topics: ['demo'],
    files: files(
      { path: 'README.md', size: 2000 },
      'LICENSE',
      '.gitignore',
      'package.json',
      'package-lock.json',
      '.github/workflows/ci.yml',
      'test/a.test.ts',
    ),
    latestRun: { status: 'completed', conclusion: 'success' },
    workflowTexts: ['run: npm test'],
    activeWeeks: 20,
  });

  it('gives a well kept repository 100', () => {
    expect(evaluateRepo(GOOD).score).toBe(100);
  });

  it('gives a bare repository a low score', () => {
    const bare = snapshot({ description: null, topics: [], files: [], pushedAt: daysAgo(900) });

    const { score } = evaluateRepo(bare);

    expect(score).not.toBeNull();
    expect(score).toBeLessThan(30);
  });

  it('returns one result per rule with evidence', () => {
    const { results } = evaluateRepo(GOOD);

    expect(results.map((r) => r.ruleId)).toEqual(RULES.map((r) => r.id));
    expect(results.every((r) => r.evidence !== '')).toBe(true);
  });

  it('does not punish a docs repository for missing tests', () => {
    const docs = snapshot({
      repoType: 'docs',
      files: files(
        { path: 'README.md', size: 900 },
        'LICENSE',
        '.gitignore',
        '.github/workflows/ci.yml',
      ),
      latestRun: { status: 'completed', conclusion: 'success' },
    });

    const { results, score } = evaluateRepo(docs);

    expect(results.find((r) => r.ruleId === 'TEST-1')?.applicable).toBe(false);
    expect(score).toBe(100);
  });

  it('keeps points inside the range even when a rule misbehaves', () => {
    const greedy: Rule = {
      id: 'G-1',
      title: 'greedy',
      category: 'hygiene',
      maxPoints: 5,
      effort: 1,
      method: '',
      limitation: '',
      evaluate: () => ({ applicable: true, points: 50, evidence: 'x', advice: null }),
    };
    const negative: Rule = {
      ...greedy,
      id: 'G-2',
      evaluate: () => ({ applicable: true, points: -3, evidence: 'x', advice: null }),
    };

    const { results } = evaluateRepo(snapshot(), [greedy, negative]);

    expect(results.map((r) => r.points)).toEqual([5, 0]);
  });

  it('adds a README: the score does not drop', () => {
    const without = evaluateRepo(snapshot({ files: files('LICENSE') })).score ?? 0;
    const withReadme =
      evaluateRepo(snapshot({ files: files('LICENSE', { path: 'README.md', size: 800 }) })).score ??
      0;

    expect(withReadme).toBeGreaterThanOrEqual(without);
  });
});

describe('repoWeight', () => {
  it.each([
    [0, 1],
    [25, 2],
    [50, 3],
    [500, 3],
    [-4, 1],
  ])('%i code files weigh %f', (count, weight) => {
    expect(repoWeight(count)).toBe(weight);
  });
});

describe('profileScore', () => {
  it('is null for no repositories', () => {
    expect(profileScore([])).toBeNull();
  });

  it('skips repositories without a score', () => {
    expect(
      profileScore([
        { score: null, codeFileCount: 10 },
        { score: 80, codeFileCount: 0 },
      ]),
    ).toBe(80);
  });

  it('lets bigger repositories count more', () => {
    const score = profileScore([
      { score: 100, codeFileCount: 50 },
      { score: 0, codeFileCount: 0 },
    ]);

    expect(score).toBe(75);
  });

  it('is a plain average when the weights are equal', () => {
    expect(
      profileScore([
        { score: 40, codeFileCount: 5 },
        { score: 60, codeFileCount: 5 },
      ]),
    ).toBe(50);
  });
});
