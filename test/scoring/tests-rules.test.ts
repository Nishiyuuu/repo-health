import { describe, expect, it } from 'vitest';
import { hasTests, testsRunInCi } from '../../src/scoring/rules/tests.js';
import { files, snapshot } from './helpers.js';

describe('TEST-1 tests exist', () => {
  it('finds a test file', () => {
    const outcome = hasTests.evaluate(snapshot({ files: files('test/app.test.ts') }));

    expect(outcome).toMatchObject({ applicable: true, points: 14 });
    expect(outcome.evidence).toContain('test/app.test.ts');
  });

  it('gives zero when there are none', () => {
    const outcome = hasTests.evaluate(snapshot({ files: files('README.md') }));

    expect(outcome).toMatchObject({ applicable: true, points: 0 });
    expect(outcome.advice).not.toBeNull();
  });

  it.each(['docs', 'config'] as const)('is not applicable to a %s repository', (repoType) => {
    expect(hasTests.evaluate(snapshot({ repoType, files: [] })).applicable).toBe(false);
  });
});

describe('TEST-2 tests run in CI', () => {
  const READY = files('test/a.test.ts', '.github/workflows/ci.yml');

  it('is not applicable without tests', () => {
    const outcome = testsRunInCi.evaluate(
      snapshot({ files: files('.github/workflows/ci.yml'), workflowTexts: ['run: npm test'] }),
    );

    expect(outcome.applicable).toBe(false);
  });

  it('is not applicable without a workflow', () => {
    const outcome = testsRunInCi.evaluate(
      snapshot({ files: files('test/a.test.ts'), workflowTexts: [] }),
    );

    expect(outcome.applicable).toBe(false);
  });

  it('is not applicable when workflow files were not fetched', () => {
    expect(testsRunInCi.evaluate(snapshot({ files: READY })).applicable).toBe(false);
  });

  it.each([
    'run: npm test',
    'run: npm run test -- --coverage',
    'run: npx vitest run',
    'run: pytest -q',
    'run: go test ./...',
    'run: cargo test',
    'run: npm run check',
    'run: ./gradlew test',
    'run: dotnet test',
  ])('recognises %s', (line) => {
    const outcome = testsRunInCi.evaluate(
      snapshot({ files: READY, workflowTexts: [`steps:\n  - ${line}`] }),
    );

    expect(outcome).toMatchObject({ applicable: true, points: 6 });
  });

  it('gives zero when the workflow only builds', () => {
    const outcome = testsRunInCi.evaluate(
      snapshot({
        files: READY,
        workflowTexts: ['steps:\n  - run: npm run build\n  - run: npm run lint'],
      }),
    );

    expect(outcome).toMatchObject({ applicable: true, points: 0 });
    expect(outcome.advice).not.toBeNull();
  });

  it('looks in every workflow file', () => {
    const outcome = testsRunInCi.evaluate(
      snapshot({ files: READY, workflowTexts: ['run: echo hi', 'run: npm test'] }),
    );

    expect(outcome.points).toBe(6);
  });
});
