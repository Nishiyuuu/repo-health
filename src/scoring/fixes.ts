import { findRule } from './ruleset.js';
import { repoWeight } from './score.js';
import type { RuleResult } from './types.js';

export type RepoForFixes = {
  fullName: string;
  codeFileCount: number;
  results: RuleResult[];
};

export type Fix = {
  ruleId: string;
  title: string;
  advice: string;
  repos: string[];
  // How many points the profile score would gain if every listed repository fixed this.
  gain: number;
  effort: number;
  priority: number;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildFixList(repos: RepoForFixes[], limit = 10): Fix[] {
  const totalWeight = repos.reduce((sum, repo) => sum + repoWeight(repo.codeFileCount), 0);
  const byRule = new Map<string, Fix>();

  if (totalWeight === 0) {
    return [];
  }

  for (const repo of repos) {
    const applicableMax = repo.results.reduce(
      (sum, result) => sum + (result.applicable ? result.maxPoints : 0),
      0,
    );

    if (applicableMax === 0) {
      continue;
    }

    for (const result of repo.results) {
      const missing = result.maxPoints - result.points;

      if (!result.applicable || missing <= 0 || result.advice === null) {
        continue;
      }

      const rule = findRule(result.ruleId);

      if (rule === undefined) {
        continue;
      }

      const gain = ((missing / applicableMax) * 100 * repoWeight(repo.codeFileCount)) / totalWeight;
      const existing = byRule.get(result.ruleId);

      if (existing === undefined) {
        byRule.set(result.ruleId, {
          ruleId: result.ruleId,
          title: rule.title,
          advice: result.advice,
          repos: [repo.fullName],
          gain,
          effort: rule.effort,
          priority: 0,
        });
      } else {
        existing.repos.push(repo.fullName);
        existing.gain += gain;
      }
    }
  }

  return [...byRule.values()]
    .map((fix) => ({ ...fix, gain: round2(fix.gain), priority: round2(fix.gain / fix.effort) }))
    .sort((a, b) => b.priority - a.priority || a.ruleId.localeCompare(b.ruleId))
    .slice(0, limit);
}
