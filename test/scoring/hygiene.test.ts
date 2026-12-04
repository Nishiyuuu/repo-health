import { describe, expect, it } from 'vitest';
import {
  hasGitignore,
  hasLockfile,
  noCommittedArtifacts,
  noSecretFiles,
} from '../../src/scoring/rules/hygiene.js';
import { files, snapshot } from './helpers.js';

describe('HYG-1 .gitignore', () => {
  it('finds it', () => {
    expect(hasGitignore.evaluate(snapshot({ files: files('.gitignore') })).points).toBe(4);
  });

  it('gives zero without it', () => {
    expect(hasGitignore.evaluate(snapshot({ files: files('README.md') })).points).toBe(0);
  });
});

describe('HYG-2 lock file', () => {
  it('is not applicable without a manifest', () => {
    expect(hasLockfile.evaluate(snapshot({ files: files('main.py') })).applicable).toBe(false);
  });

  it('is not applicable to a docs repository', () => {
    expect(
      hasLockfile.evaluate(snapshot({ repoType: 'docs', files: files('package.json') })).applicable,
    ).toBe(false);
  });

  it('is not applicable for requirements.txt, which has no lock file', () => {
    expect(hasLockfile.evaluate(snapshot({ files: files('requirements.txt') })).applicable).toBe(
      false,
    );
  });

  it.each([
    ['package.json', 'package-lock.json'],
    ['package.json', 'pnpm-lock.yaml'],
    ['package.json', 'yarn.lock'],
    ['Cargo.toml', 'Cargo.lock'],
    ['go.mod', 'go.sum'],
    ['pyproject.toml', 'poetry.lock'],
  ])('%s with %s', (manifest, lock) => {
    expect(hasLockfile.evaluate(snapshot({ files: files(manifest, lock) }))).toMatchObject({
      applicable: true,
      points: 3,
    });
  });

  it('gives zero when the lock file is missing', () => {
    const outcome = hasLockfile.evaluate(snapshot({ files: files('package.json') }));

    expect(outcome).toMatchObject({ applicable: true, points: 0 });
    expect(outcome.evidence).toContain('package.json');
  });
});

describe('HYG-3 no committed artifacts', () => {
  it('passes a clean tree', () => {
    expect(noCommittedArtifacts.evaluate(snapshot({ files: files('src/a.ts') })).points).toBe(4);
  });

  it.each(['node_modules/x/index.js', 'dist/bundle.js', 'packages/a/node_modules/x.js'])(
    'catches %s',
    (path) => {
      expect(noCommittedArtifacts.evaluate(snapshot({ files: files(path) })).points).toBe(0);
    },
  );
});

describe('HYG-4 no suspicious files', () => {
  it('passes a clean tree and a template', () => {
    expect(
      noSecretFiles.evaluate(snapshot({ files: files('.env.example', 'src/a.ts') })).points,
    ).toBe(4);
  });

  it.each(['.env', 'server.pem', 'id_rsa', 'config/.env.local'])('catches %s', (path) => {
    const outcome = noSecretFiles.evaluate(snapshot({ files: files(path) }));

    expect(outcome.points).toBe(0);
    expect(outcome.evidence).toContain(path);
  });
});
