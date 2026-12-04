import { isTestPath, isWorkflowFile } from '../paths.js';
import type { Rule } from '../types.js';

const TEST_COMMAND =
  /\b(npm\s+(run\s+)?test|npm\s+t|yarn\s+(run\s+)?test|pnpm\s+(run\s+)?test|npm\s+run\s+check|vitest|jest|mocha|pytest|python\s+-m\s+(pytest|unittest)|go\s+test|cargo\s+test|mvn\s+.*\b(test|verify)|gradlew?\s+.*\btest|dotnet\s+test|phpunit|rspec|make\s+test|ctest)\b/i;

export const hasTests: Rule = {
  id: 'TEST-1',
  title: 'Tests exist',
  category: 'tests',
  maxPoints: 14,
  effort: 3,
  method:
    'Paths that look like tests: test, tests, __tests__ or spec folders, *.test.* and *.spec.* files, test_*.py, *_test.go, *Test.java. ' +
    'Not scored for repositories that are mostly documents or configuration.',
  limitation: 'A tests folder proves that tests exist, not that they are good.',
  evaluate(repo) {
    if (repo.repoType !== 'code') {
      return {
        applicable: false,
        points: 0,
        evidence: `A ${repo.repoType} repository, tests are not expected`,
        advice: null,
      };
    }

    const tests = repo.files.filter((file) => isTestPath(file.path));

    if (tests.length === 0) {
      return {
        applicable: true,
        points: 0,
        evidence: 'No test files or folders found',
        advice: 'Add tests for the main logic',
      };
    }

    return {
      applicable: true,
      points: 14,
      evidence: `Found ${tests[0]?.path ?? 'tests'}`,
      advice: null,
    };
  },
};

export const testsRunInCi: Rule = {
  id: 'TEST-2',
  title: 'Tests run in CI',
  category: 'tests',
  maxPoints: 6,
  effort: 1,
  method:
    'A workflow file contains a known test command (npm test, pytest, go test and similar). ' +
    'Needs the text of the workflow files, so it is not scored when they were not fetched.',
  limitation: 'Commands hidden in scripts or reusable workflows are not seen.',
  evaluate(repo) {
    const hasTestFiles = repo.files.some((file) => isTestPath(file.path));
    const hasWorkflowFile = repo.files.some((file) => isWorkflowFile(file.path));

    if (repo.repoType !== 'code' || !hasTestFiles || !hasWorkflowFile) {
      return {
        applicable: false,
        points: 0,
        evidence: 'Needs both tests and a workflow, see TEST-1 and CI-1',
        advice: null,
      };
    }

    if (repo.workflowTexts === undefined) {
      return {
        applicable: false,
        points: 0,
        evidence: 'Workflow files were not fetched',
        advice: null,
      };
    }

    if (repo.workflowTexts.some((text) => TEST_COMMAND.test(text))) {
      return {
        applicable: true,
        points: 6,
        evidence: 'A workflow runs a test command',
        advice: null,
      };
    }

    return {
      applicable: true,
      points: 0,
      evidence: 'No test command found in the workflow files',
      advice: 'Add a step that runs the tests to the workflow',
    };
  },
};

export const testRules: Rule[] = [hasTests, testsRunInCi];
