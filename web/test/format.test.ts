import { describe, expect, it } from 'vitest';
import { describeFailure, formatPoints, formatScore, toneOf } from '../src/format.js';

describe('toneOf', () => {
  it.each([
    [null, 'none'],
    [0, 'poor'],
    [44.9, 'poor'],
    [45, 'fair'],
    [74.9, 'fair'],
    [75, 'good'],
    [100, 'good'],
  ] as const)('%s is %s', (score, tone) => {
    expect(toneOf(score)).toBe(tone);
  });
});

describe('formatScore', () => {
  it('rounds and shows a dash for no score', () => {
    expect(formatScore(72.5)).toBe('73');
    expect(formatScore(null)).toBe('–');
  });
});

describe('formatPoints', () => {
  it('keeps one decimal only when needed', () => {
    expect(formatPoints(4)).toBe('4');
    expect(formatPoints(2.5)).toBe('2.5');
  });
});

describe('describeFailure', () => {
  it('explains known codes and falls back for the rest', () => {
    expect(describeFailure('NotFoundError')).toMatch(/could not find/);
    expect(describeFailure('Weird')).toMatch(/could not be completed/);
    expect(describeFailure(null)).toMatch(/could not be completed/);
  });
});
