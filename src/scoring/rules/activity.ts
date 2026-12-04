import {
  ACTIVITY_WINDOW_WEEKS,
  FRESH_PUSH_DAYS,
  FULL_ACTIVITY_WEEKS,
  OLD_PUSH_DAYS,
} from '../config.js';
import type { Rule } from '../types.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const recentPush: Rule = {
  id: 'ACT-1',
  title: 'Recent push',
  category: 'activity',
  maxPoints: 12,
  effort: 1,
  method: `The last push was at most ${FRESH_PUSH_DAYS} days ago (full points) or at most ${OLD_PUSH_DAYS} days ago (half). Archived repositories are not scored.`,
  limitation:
    'A finished project does not need new commits, so an old date is not always a problem.',
  evaluate(repo) {
    if (repo.isArchived) {
      return { applicable: false, points: 0, evidence: 'The repository is archived', advice: null };
    }

    if (repo.pushedAt === null) {
      return {
        applicable: true,
        points: 0,
        evidence: 'Nothing was ever pushed',
        advice: 'Push a first commit',
      };
    }

    const days = Math.max(0, Math.floor((repo.now.getTime() - repo.pushedAt.getTime()) / DAY_MS));

    if (days <= FRESH_PUSH_DAYS) {
      return {
        applicable: true,
        points: 12,
        evidence: `Last push ${days} day(s) ago`,
        advice: null,
      };
    }

    if (days <= OLD_PUSH_DAYS) {
      return {
        applicable: true,
        points: 6,
        evidence: `Last push ${days} days ago`,
        advice: 'Make a fresh commit, even a small one, to show the project is alive',
      };
    }

    return {
      applicable: true,
      points: 0,
      evidence: `Last push ${days} days ago`,
      advice: 'Make a fresh commit or archive the repository if it is finished',
    };
  },
};

export const regularCommits: Rule = {
  id: 'ACT-2',
  title: 'Regular commits',
  category: 'activity',
  maxPoints: 8,
  effort: 3,
  method: `Number of different weeks with commits in the last ${ACTIVITY_WINDOW_WEEKS} weeks. ${FULL_ACTIVITY_WEEKS} weeks or more give full points. Needs one extra request, so it is not scored when the commits were not fetched.`,
  limitation: 'Counts weeks, not the size of the work. Only the default branch is looked at.',
  evaluate(repo) {
    if (repo.isArchived) {
      return { applicable: false, points: 0, evidence: 'The repository is archived', advice: null };
    }

    if (repo.activeWeeks === undefined) {
      return {
        applicable: false,
        points: 0,
        evidence: 'Commit history was not fetched',
        advice: null,
      };
    }

    const weeks = Math.min(repo.activeWeeks, FULL_ACTIVITY_WEEKS);
    const points = Math.round((8 * weeks * 100) / FULL_ACTIVITY_WEEKS) / 100;

    return {
      applicable: true,
      points,
      evidence: `Commits in ${repo.activeWeeks} of the last ${ACTIVITY_WINDOW_WEEKS} weeks`,
      advice: points < 8 ? 'Commit in small steps and more often' : null,
    };
  },
};

export const activityRules: Rule[] = [recentPush, regularCommits];
