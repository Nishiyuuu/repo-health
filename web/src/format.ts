import type { Category } from './api.js';

export const CATEGORY_LABELS: Record<Category, string> = {
  documentation: 'Documentation',
  ci: 'CI',
  tests: 'Tests',
  activity: 'Activity',
  hygiene: 'Hygiene',
};

export const SKIPPED_LABELS: Record<string, string> = {
  fork: 'Fork',
  archived: 'Archived',
  limit: 'Over the limit',
  not_found: 'Not found',
  empty: 'Empty repository',
  fetch_failed: 'Could not be read',
};

export const SKIPPED_EXPLANATIONS: Record<string, string> = {
  fork: 'Forks are left out of the score unless you include them.',
  archived: 'Archived repositories are not scored.',
  limit: 'Only the most recently updated repositories are analysed.',
  not_found: 'GitHub no longer has this repository.',
  empty: 'The repository has no commits yet.',
  fetch_failed: 'GitHub did not answer for this repository. Run the analysis again later.',
};

const ERROR_MESSAGES: Record<string, string> = {
  NotFoundError: 'GitHub could not find this account.',
  GitHubApiError: 'GitHub returned an error while the repositories were being listed.',
  NetworkError: 'GitHub could not be reached.',
};

export function describeFailure(errorCode: string | null): string {
  return (
    (errorCode !== null && ERROR_MESSAGES[errorCode]) || 'The analysis could not be completed.'
  );
}

export type Tone = 'good' | 'fair' | 'poor' | 'none';

export function toneOf(score: number | null): Tone {
  if (score === null) {
    return 'none';
  }

  if (score >= 75) {
    return 'good';
  }

  return score >= 45 ? 'fair' : 'poor';
}

export function formatScore(score: number | null): string {
  return score === null ? '–' : String(Math.round(score));
}

export function formatDate(iso: string | null): string {
  if (iso === null) {
    return 'never';
  }

  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function formatPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}
