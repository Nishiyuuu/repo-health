import { WEIGHT_CODE_FILES_CAP, WEIGHT_MAX_EXTRA } from './config.js';
import { RULES } from './ruleset.js';
import type { RepoScore, RepoSnapshot, Rule, RuleResult } from './types.js';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toResult(rule: Rule, repo: RepoSnapshot): RuleResult {
  const outcome = rule.evaluate(repo);
  const points = outcome.applicable ? Math.min(Math.max(outcome.points, 0), rule.maxPoints) : 0;

  return {
    ruleId: rule.id,
    applicable: outcome.applicable,
    points,
    maxPoints: rule.maxPoints,
    evidence: outcome.evidence,
    advice: outcome.advice,
  };
}

// Rules that do not apply are left out of both sums, so their weight is shared by the others
// and the result is still a share of 100.
export function normalize(results: RuleResult[]): number | null {
  let earned = 0;
  let possible = 0;

  for (const result of results) {
    if (result.applicable) {
      earned += result.points;
      possible += result.maxPoints;
    }
  }

  if (possible === 0) {
    return null;
  }

  return round2((earned / possible) * 100);
}

export function evaluateRepo(repo: RepoSnapshot, rules: Rule[] = RULES): RepoScore {
  const results = rules.map((rule) => toResult(rule, repo));

  return { score: normalize(results), results };
}

export function repoWeight(codeFileCount: number): number {
  const capped = Math.min(Math.max(codeFileCount, 0), WEIGHT_CODE_FILES_CAP);

  return 1 + (WEIGHT_MAX_EXTRA * capped) / WEIGHT_CODE_FILES_CAP;
}

export type ScoredRepo = {
  score: number | null;
  codeFileCount: number;
};

export function profileScore(repos: ScoredRepo[]): number | null {
  let weighted = 0;
  let totalWeight = 0;

  for (const repo of repos) {
    if (repo.score === null) {
      continue;
    }

    const weight = repoWeight(repo.codeFileCount);
    weighted += repo.score * weight;
    totalWeight += weight;
  }

  return totalWeight === 0 ? null : round2(weighted / totalWeight);
}
