import { activityRules } from './rules/activity.js';
import { ciRules } from './rules/ci.js';
import { documentationRules } from './rules/documentation.js';
import { hygieneRules } from './rules/hygiene.js';
import { testRules } from './rules/tests.js';
import type { Category, Rule } from './types.js';

export const RULES: Rule[] = [
  ...documentationRules,
  ...ciRules,
  ...testRules,
  ...activityRules,
  ...hygieneRules,
];

export function findRule(id: string): Rule | undefined {
  return RULES.find((rule) => rule.id === id);
}

export function categoryWeights(rules: Rule[] = RULES): Record<Category, number> {
  const weights: Record<Category, number> = {
    documentation: 0,
    ci: 0,
    tests: 0,
    activity: 0,
    hygiene: 0,
  };

  for (const rule of rules) {
    weights[rule.category] += rule.maxPoints;
  }

  return weights;
}
