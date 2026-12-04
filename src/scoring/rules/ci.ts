import { isWorkflowFile } from '../paths.js';
import type { Rule } from '../types.js';

export const hasWorkflow: Rule = {
  id: 'CI-1',
  title: 'CI workflow exists',
  category: 'ci',
  maxPoints: 12,
  effort: 2,
  method: 'At least one .yml or .yaml file in .github/workflows.',
  limitation: 'Other CI systems (GitLab CI, CircleCI) are not recognised.',
  evaluate(repo) {
    const workflows = repo.files.filter((file) => isWorkflowFile(file.path));

    if (workflows.length === 0) {
      return {
        applicable: true,
        points: 0,
        evidence: 'No files in .github/workflows',
        advice: 'Add a GitHub Actions workflow that builds and tests the project',
      };
    }

    return {
      applicable: true,
      points: 12,
      evidence: `Found ${workflows.map((file) => file.path).join(', ')}`,
      advice: null,
    };
  },
};

export const lastRunPassed: Rule = {
  id: 'CI-2',
  title: 'Last CI run on the default branch passed',
  category: 'ci',
  maxPoints: 8,
  effort: 2,
  method:
    'The newest workflow run on the default branch finished with success. ' +
    'If there is no workflow, no run, or the run is still going, the rule is not scored.',
  limitation: 'Only the latest run is looked at, and GitHub keeps run history for a limited time.',
  evaluate(repo) {
    const hasWorkflowFile = repo.files.some((file) => isWorkflowFile(file.path));

    if (!hasWorkflowFile) {
      return { applicable: false, points: 0, evidence: 'No workflow, see CI-1', advice: null };
    }

    const run = repo.latestRun;

    if (run === undefined) {
      return {
        applicable: false,
        points: 0,
        evidence: 'Workflow runs were not requested',
        advice: null,
      };
    }

    if (run === null) {
      return {
        applicable: false,
        points: 0,
        evidence: 'The workflow has not run yet',
        advice: null,
      };
    }

    if (run.conclusion === null) {
      return {
        applicable: false,
        points: 0,
        evidence: `The latest run is ${run.status ?? 'unfinished'}`,
        advice: null,
      };
    }

    if (run.conclusion === 'success') {
      return { applicable: true, points: 8, evidence: 'The latest run succeeded', advice: null };
    }

    return {
      applicable: true,
      points: 0,
      evidence: `The latest run ended with ${run.conclusion}`,
      advice: 'Fix the failing build on the default branch',
    };
  },
};

export const ciRules: Rule[] = [hasWorkflow, lastRunPassed];
