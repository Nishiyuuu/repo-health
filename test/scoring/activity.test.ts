import { describe, expect, it } from 'vitest';
import { recentPush, regularCommits } from '../../src/scoring/rules/activity.js';
import { daysAgo, snapshot } from './helpers.js';

describe('ACT-1 recent push', () => {
  it.each([
    [0, 12],
    [90, 12],
    [91, 6],
    [365, 6],
    [366, 0],
    [1000, 0],
  ])('a push %i days ago gets %i points', (days, points) => {
    const outcome = recentPush.evaluate(snapshot({ pushedAt: daysAgo(days) }));

    expect(outcome).toMatchObject({ applicable: true, points });
    expect(outcome.advice === null).toBe(points === 12);
  });

  it('is not applicable to an archived repository', () => {
    expect(
      recentPush.evaluate(snapshot({ isArchived: true, pushedAt: daysAgo(900) })).applicable,
    ).toBe(false);
  });

  it('gives zero when nothing was ever pushed', () => {
    expect(recentPush.evaluate(snapshot({ pushedAt: null }))).toMatchObject({
      applicable: true,
      points: 0,
    });
  });

  it('treats a push dated in the future as fresh', () => {
    expect(recentPush.evaluate(snapshot({ pushedAt: daysAgo(-1) })).points).toBe(12);
  });
});

describe('ACT-2 regular commits', () => {
  it('is not applicable when the history was not fetched', () => {
    expect(regularCommits.evaluate(snapshot()).applicable).toBe(false);
  });

  it('is not applicable to an archived repository', () => {
    expect(regularCommits.evaluate(snapshot({ isArchived: true, activeWeeks: 5 })).applicable).toBe(
      false,
    );
  });

  it.each([
    [0, 0],
    [1, 0.62],
    [13, 8],
    [26, 8],
  ])('%i active weeks give %f points', (activeWeeks, points) => {
    expect(regularCommits.evaluate(snapshot({ activeWeeks })).points).toBe(points);
  });

  it('keeps the evidence readable', () => {
    expect(regularCommits.evaluate(snapshot({ activeWeeks: 4 })).evidence).toBe(
      'Commits in 4 of the last 26 weeks',
    );
  });
});
