import { describe, expect, it } from 'vitest';
import { describeMethodology } from '../../src/scoring/methodology.js';

describe('describeMethodology', () => {
  const methodology = describeMethodology();

  it('carries the ruleset version', () => {
    expect(methodology.version).toBe('v1');
  });

  it('lists every rule with a method and a limitation', () => {
    expect(methodology.rules.length).toBeGreaterThanOrEqual(13);

    for (const rule of methodology.rules) {
      expect(rule.method.length).toBeGreaterThan(10);
      expect(rule.limitation.length).toBeGreaterThan(5);
    }
  });

  it('shows category points that add up to 100', () => {
    const total = methodology.categories.reduce((sum, entry) => sum + entry.points, 0);

    expect(total).toBe(100);
  });

  it('admits that the score is a heuristic', () => {
    expect(methodology.limitations.join(' ')).toContain('heuristic');
  });
});
