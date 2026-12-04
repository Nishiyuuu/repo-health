import { RULES } from '../scoring/ruleset.js';
import { repoWeight } from '../scoring/score.js';
import type { Category, RuleResult } from '../scoring/types.js';

export type RepoResults = {
  codeFileCount: number;
  results: RuleResult[];
};

export type CategoryScore = {
  category: Category;
  // 0 to 100, or null when no rule of this category applied to any repository.
  score: number | null;
};

const CATEGORIES: Category[] = ['documentation', 'ci', 'tests', 'activity', 'hygiene'];

function categoryOf(ruleId: string): Category | undefined {
  return RULES.find((rule) => rule.id === ruleId)?.category;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// Per repository a category is a share of its applicable points. The profile value is the
// average of those shares, weighted like the profile score.
export function categoryScores(repos: RepoResults[]): CategoryScore[] {
  return CATEGORIES.map((category) => {
    let weighted = 0;
    let totalWeight = 0;

    for (const repo of repos) {
      let earned = 0;
      let possible = 0;

      for (const result of repo.results) {
        if (result.applicable && categoryOf(result.ruleId) === category) {
          earned += result.points;
          possible += result.maxPoints;
        }
      }

      if (possible === 0) {
        continue;
      }

      const weight = repoWeight(repo.codeFileCount);
      weighted += (earned / possible) * 100 * weight;
      totalWeight += weight;
    }

    return { category, score: totalWeight === 0 ? null : round2(weighted / totalWeight) };
  });
}
