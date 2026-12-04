import { describe, expect, it } from 'vitest';
import { categoryScores } from '../src/analysis/report.js';
import { evaluateRepo } from '../src/scoring/score.js';
import { files, snapshot } from './scoring/helpers.js';

function resultsFor(paths: string[], codeFileCount = 0) {
  return {
    codeFileCount,
    results: evaluateRepo(snapshot({ files: files(...paths), codeFileCount })).results,
  };
}

const byCategory = (scores: ReturnType<typeof categoryScores>) =>
  Object.fromEntries(scores.map((entry) => [entry.category, entry.score]));

describe('categoryScores', () => {
  it('has a null score for every category without repositories', () => {
    expect(byCategory(categoryScores([]))).toEqual({
      documentation: null,
      ci: null,
      tests: null,
      activity: null,
      hygiene: null,
    });
  });

  it('shows where a repository is strong and where it is weak', () => {
    const scores = byCategory(categoryScores([resultsFor(['.gitignore', 'LICENSE'])]));

    expect(scores['hygiene']).toBe((100 * (4 + 4 + 4)) / 12);
    expect(scores['ci']).toBe(0);
    expect(scores['tests']).toBe(0);
  });

  it('leaves out categories whose rules never applied', () => {
    const docsOnly = {
      codeFileCount: 0,
      results: evaluateRepo(snapshot({ repoType: 'docs', files: files('README.md') })).results,
    };

    expect(byCategory(categoryScores([docsOnly]))['tests']).toBeNull();
  });

  it('weights bigger repositories more', () => {
    const small = resultsFor([], 0);
    const big = resultsFor(['.gitignore'], 50);

    const equal = byCategory(categoryScores([small, { ...big, codeFileCount: 0 }]));
    const weighted = byCategory(categoryScores([small, big]));

    // The small repo scores 8 of 12 on hygiene, the big one 12 of 12.
    expect(equal['hygiene']).toBeCloseTo((66.67 + 100) / 2, 1);
    expect(weighted['hygiene']).toBeCloseTo((66.67 * 1 + 100 * 3) / 4, 1);
  });
});
