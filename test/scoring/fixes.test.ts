import { describe, expect, it } from 'vitest';
import { buildFixList, type RepoForFixes } from '../../src/scoring/fixes.js';
import { evaluateRepo } from '../../src/scoring/score.js';
import { files, snapshot } from './helpers.js';

function repoFrom(fullName: string, paths: string[], codeFileCount = 0): RepoForFixes {
  const { results } = evaluateRepo(snapshot({ fullName, files: files(...paths), codeFileCount }));

  return { fullName, codeFileCount, results };
}

describe('buildFixList', () => {
  it('is empty without repositories', () => {
    expect(buildFixList([])).toEqual([]);
  });

  it('is empty when nothing can be improved', () => {
    const repo = repoFrom('a/perfect', ['README.md', 'LICENSE', '.gitignore']);
    const clean: RepoForFixes = {
      ...repo,
      results: repo.results.map((r) => ({ ...r, points: r.maxPoints, advice: null })),
    };

    expect(buildFixList([clean])).toEqual([]);
  });

  it('lists a missing license with the repositories that lack it', () => {
    const fixes = buildFixList([
      repoFrom('a/one', ['README.md']),
      repoFrom('a/two', ['README.md', 'LICENSE']),
      repoFrom('a/three', ['README.md']),
    ]);

    const license = fixes.find((fix) => fix.ruleId === 'DOC-3');

    expect(license?.repos).toEqual(['a/one', 'a/three']);
    expect(license?.advice).toBe('Add a license file');
  });

  it('puts cheap fixes with a big gain first', () => {
    const fixes = buildFixList([repoFrom('a/one', [])]);
    const priorities = fixes.map((fix) => fix.priority);

    expect(priorities).toEqual([...priorities].sort((a, b) => b - a));
    expect(fixes[0]?.effort).toBe(1);
  });

  it('ranks by gain divided by effort', () => {
    const fixes = buildFixList([repoFrom('a/one', [])]);

    for (const fix of fixes) {
      expect(fix.priority).toBeCloseTo(fix.gain / fix.effort, 1);
    }
  });

  it('a hard fix can still come first when it is worth much more', () => {
    const fixes = buildFixList([repoFrom('a/one', [])]);
    const tests = fixes.find((fix) => fix.ruleId === 'TEST-1');
    const gitignore = fixes.find((fix) => fix.ruleId === 'HYG-1');

    expect(tests?.effort).toBe(3);
    expect(gitignore?.effort).toBe(1);
    expect(tests?.priority ?? 0).toBeGreaterThan(gitignore?.priority ?? 0);
  });

  it('respects the limit', () => {
    expect(buildFixList([repoFrom('a/one', [])], 3)).toHaveLength(3);
  });

  it('gives a larger gain for a larger repository', () => {
    const small = repoFrom('a/small', [], 0);
    const big = repoFrom('a/big', [], 50);
    const onlySmall = buildFixList([small, repoFrom('a/other', ['README.md', 'LICENSE'], 0)]);
    const onlyBig = buildFixList([big, repoFrom('a/other', ['README.md', 'LICENSE'], 0)]);

    const smallGain = onlySmall.find((fix) => fix.ruleId === 'DOC-3')?.gain ?? 0;
    const bigGain = onlyBig.find((fix) => fix.ruleId === 'DOC-3')?.gain ?? 0;

    expect(bigGain).toBeGreaterThan(smallGain);
  });

  it('skips rules that did not apply', () => {
    const fixes = buildFixList([repoFrom('a/one', [])]);

    expect(fixes.find((fix) => fix.ruleId === 'DOC-2')).toBeUndefined();
    expect(fixes.find((fix) => fix.ruleId === 'DOC-5')).toBeUndefined();
  });
});
