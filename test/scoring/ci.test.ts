import { describe, expect, it } from 'vitest';
import { hasWorkflow, lastRunPassed } from '../../src/scoring/rules/ci.js';
import { files, snapshot } from './helpers.js';

const WITH_WORKFLOW = files('.github/workflows/ci.yml');

describe('CI-1 workflow exists', () => {
  it('gives full points with a workflow file', () => {
    const outcome = hasWorkflow.evaluate(snapshot({ files: WITH_WORKFLOW }));

    expect(outcome.points).toBe(12);
    expect(outcome.evidence).toContain('.github/workflows/ci.yml');
  });

  it('gives zero with advice when there is none', () => {
    const outcome = hasWorkflow.evaluate(snapshot({ files: files('README.md') }));

    expect(outcome.points).toBe(0);
    expect(outcome.advice).not.toBeNull();
  });

  it('does not count a non-yaml file in the folder', () => {
    expect(
      hasWorkflow.evaluate(snapshot({ files: files('.github/workflows/notes.md') })).points,
    ).toBe(0);
  });
});

describe('CI-2 last run passed', () => {
  it('is not applicable without a workflow', () => {
    const outcome = lastRunPassed.evaluate(
      snapshot({ files: [], latestRun: { status: 'completed', conclusion: 'success' } }),
    );

    expect(outcome.applicable).toBe(false);
  });

  it('is not applicable when runs were not requested', () => {
    expect(lastRunPassed.evaluate(snapshot({ files: WITH_WORKFLOW })).applicable).toBe(false);
  });

  it('is not applicable when there are no runs', () => {
    expect(
      lastRunPassed.evaluate(snapshot({ files: WITH_WORKFLOW, latestRun: null })).applicable,
    ).toBe(false);
  });

  it('is not applicable while the run is still going', () => {
    const outcome = lastRunPassed.evaluate(
      snapshot({ files: WITH_WORKFLOW, latestRun: { status: 'in_progress', conclusion: null } }),
    );

    expect(outcome.applicable).toBe(false);
  });

  it('gives full points for a successful run', () => {
    const outcome = lastRunPassed.evaluate(
      snapshot({ files: WITH_WORKFLOW, latestRun: { status: 'completed', conclusion: 'success' } }),
    );

    expect(outcome).toMatchObject({ applicable: true, points: 8, advice: null });
  });

  it.each(['failure', 'cancelled', 'timed_out'])('gives zero for %s', (conclusion) => {
    const outcome = lastRunPassed.evaluate(
      snapshot({ files: WITH_WORKFLOW, latestRun: { status: 'completed', conclusion } }),
    );

    expect(outcome).toMatchObject({ applicable: true, points: 0 });
    expect(outcome.evidence).toContain(conclusion);
    expect(outcome.advice).not.toBeNull();
  });
});
