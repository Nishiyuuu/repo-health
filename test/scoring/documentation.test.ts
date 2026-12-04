import { describe, expect, it } from 'vitest';
import {
  communityFiles,
  descriptionAndTopics,
  licenseExists,
  readmeExists,
  readmeIsSubstantial,
} from '../../src/scoring/rules/documentation.js';
import { files, snapshot } from './helpers.js';

describe('DOC-1 README exists', () => {
  it('gives full points when a README is in the root', () => {
    const outcome = readmeExists.evaluate(snapshot({ files: files('README.md') }));

    expect(outcome).toMatchObject({ applicable: true, points: 8, advice: null });
    expect(outcome.evidence).toContain('README.md');
  });

  it('gives zero and advice when there is no README', () => {
    const outcome = readmeExists.evaluate(snapshot({ files: files('src/a.ts') }));

    expect(outcome.points).toBe(0);
    expect(outcome.advice).not.toBeNull();
  });

  it('ignores a README in a subfolder', () => {
    expect(readmeExists.evaluate(snapshot({ files: files('docs/README.md') })).points).toBe(0);
  });
});

describe('DOC-2 README has real content', () => {
  it('is not applicable without a README, so nobody is punished twice', () => {
    expect(readmeIsSubstantial.evaluate(snapshot({ files: [] })).applicable).toBe(false);
  });

  it.each([
    [0, 0],
    [499, 0],
    [500, 7],
    [20_000, 7],
  ])('README of %i bytes gets %i points', (size, points) => {
    const outcome = readmeIsSubstantial.evaluate(
      snapshot({ files: files({ path: 'README.md', size }) }),
    );

    expect(outcome.applicable).toBe(true);
    expect(outcome.points).toBe(points);
  });

  it('treats an unknown size as empty', () => {
    expect(readmeIsSubstantial.evaluate(snapshot({ files: files('README.md') })).points).toBe(0);
  });
});

describe('DOC-3 license', () => {
  it('finds a license', () => {
    expect(licenseExists.evaluate(snapshot({ files: files('LICENSE') })).points).toBe(4);
  });

  it('gives zero without one', () => {
    expect(licenseExists.evaluate(snapshot({ files: files('README.md') })).points).toBe(0);
  });
});

describe('DOC-4 description and topics', () => {
  it.each([
    ['both', 'A tool', ['cli'], 3],
    ['description only', 'A tool', [], 2],
    ['topics only', null, ['cli'], 1],
    ['neither', null, [], 0],
    ['blank description', '   ', [], 0],
  ])('%s', (_name, description, topics, points) => {
    const outcome = descriptionAndTopics.evaluate(snapshot({ description, topics }));

    expect(outcome.points).toBe(points);
    expect(outcome.advice === null).toBe(points === 3);
  });
});

describe('DOC-5 community files', () => {
  it('is not applicable when none of the files exist', () => {
    expect(communityFiles.evaluate(snapshot({ files: files('README.md') })).applicable).toBe(false);
  });

  it('gives one point per kind', () => {
    const outcome = communityFiles.evaluate(
      snapshot({ files: files('CONTRIBUTING.md', '.github/ISSUE_TEMPLATE/bug.md') }),
    );

    expect(outcome).toMatchObject({ applicable: true, points: 2 });
  });

  it('gives all three points when everything is there', () => {
    const outcome = communityFiles.evaluate(
      snapshot({
        files: files('CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', '.github/pull_request_template.md'),
      }),
    );

    expect(outcome.points).toBe(3);
  });
});
