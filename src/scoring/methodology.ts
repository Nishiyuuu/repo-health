import { RULESET_VERSION } from './config.js';
import { RULES, categoryWeights } from './ruleset.js';
import type { Category } from './types.js';

export type MethodologyRule = {
  id: string;
  title: string;
  category: Category;
  maxPoints: number;
  effort: number;
  method: string;
  limitation: string;
};

export type Methodology = {
  version: string;
  categories: { category: Category; points: number }[];
  rules: MethodologyRule[];
  principles: string[];
  limitations: string[];
};

const PRINCIPLES = [
  'Every point has a rule, a piece of evidence and a piece of advice.',
  'Only things that can be checked from the file tree and repository metadata are scored. Code is never read.',
  'One problem is scored once: a rule that depends on another one is skipped when the first one already failed.',
  'A rule that does not apply to a repository (for example tests in a documents-only repository) is skipped and its weight is shared by the other rules, so the score is still out of 100.',
  'Forks and archived repositories are left out of the profile score by default.',
];

const LIMITATIONS = [
  'This is a heuristic, not a judgement of the quality of your work.',
  'A tests folder shows that tests exist, not that they are good.',
  'A small script may not need tests, a license or CI. The rules cannot tell.',
  'Private repositories are not visible to this service.',
  'A result is a snapshot of one moment. GitHub data can be cached for a few hours.',
];

export function describeMethodology(): Methodology {
  const weights = categoryWeights();

  return {
    version: RULESET_VERSION,
    categories: (Object.keys(weights) as Category[]).map((category) => ({
      category,
      points: weights[category],
    })),
    rules: RULES.map(({ id, title, category, maxPoints, effort, method, limitation }) => ({
      id,
      title,
      category,
      maxPoints,
      effort,
      method,
      limitation,
    })),
    principles: PRINCIPLES,
    limitations: LIMITATIONS,
  };
}
