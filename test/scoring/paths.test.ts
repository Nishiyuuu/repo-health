import { describe, expect, it } from 'vitest';
import {
  classifyRepoType,
  compactFiles,
  countCodeFiles,
  extensionOf,
  isCodeOfConduct,
  isContributing,
  isIssueOrPullRequestTemplate,
  isLicense,
  isReadme,
  isSecretPath,
  isTestPath,
  isWorkflowFile,
  lockfilesFor,
} from '../../src/scoring/paths.js';

const files = (...paths: string[]) => paths.map((path) => ({ path }));

describe('extensionOf', () => {
  it.each([
    ['src/index.ts', 'ts'],
    ['README.MD', 'md'],
    ['a/b.test.js', 'js'],
    ['Makefile', ''],
    ['.gitignore', ''],
    ['dir.with.dots/file', ''],
  ])('%s -> %j', (path, expected) => {
    expect(extensionOf(path)).toBe(expected);
  });
});

describe('path matchers', () => {
  it.each([
    ['README.md', true],
    ['readme', true],
    ['Readme.rst', true],
    ['docs/README.md', false],
    ['READMEFIRST.md', false],
  ])('isReadme(%s) = %s', (path, expected) => {
    expect(isReadme(path)).toBe(expected);
  });

  it.each([
    ['LICENSE', true],
    ['LICENSE.md', true],
    ['LICENCE.txt', true],
    ['COPYING', true],
    ['src/LICENSE', false],
    ['LICENSES/MIT.txt', false],
  ])('isLicense(%s) = %s', (path, expected) => {
    expect(isLicense(path)).toBe(expected);
  });

  it('finds contributing, code of conduct and templates', () => {
    expect(isContributing('CONTRIBUTING.md')).toBe(true);
    expect(isContributing('.github/CONTRIBUTING.md')).toBe(true);
    expect(isCodeOfConduct('CODE_OF_CONDUCT.md')).toBe(true);
    expect(isIssueOrPullRequestTemplate('.github/ISSUE_TEMPLATE/bug.md')).toBe(true);
    expect(isIssueOrPullRequestTemplate('.github/pull_request_template.md')).toBe(true);
    expect(isIssueOrPullRequestTemplate('docs/ISSUE_TEMPLATE/bug.md')).toBe(false);
  });

  it.each([
    ['.github/workflows/ci.yml', true],
    ['.github/workflows/deploy.yaml', true],
    ['.github/workflows/readme.md', false],
    ['.github/workflows/sub/ci.yml', false],
    ['workflows/ci.yml', false],
  ])('isWorkflowFile(%s) = %s', (path, expected) => {
    expect(isWorkflowFile(path)).toBe(expected);
  });

  it.each([
    ['test/app.test.ts', true],
    ['tests/test_api.py', true],
    ['src/__tests__/a.js', true],
    ['src/app.spec.ts', true],
    ['pkg/handler_test.go', true],
    ['src/main/FooTest.java', true],
    ['test_utils.py', true],
    ['src/latest/file.ts', false],
    ['src/contest.ts', false],
    ['node_modules/lib/test/a.js', false],
  ])('isTestPath(%s) = %s', (path, expected) => {
    expect(isTestPath(path)).toBe(expected);
  });

  it.each([
    ['.env', true],
    ['config/.env.production', true],
    ['.env.example', false],
    ['.env.sample', false],
    ['certs/server.pem', true],
    ['id_rsa', true],
    ['keys/id_ed25519', true],
    ['id_rsa.pub', false],
    ['private.key', true],
    ['node_modules/pkg/.env', false],
    ['src/environment.ts', false],
  ])('isSecretPath(%s) = %s', (path, expected) => {
    expect(isSecretPath(path)).toBe(expected);
  });
});

describe('lockfilesFor', () => {
  it('knows the lock files of common manifests', () => {
    expect(lockfilesFor('package.json')).toContain('package-lock.json');
    expect(lockfilesFor('Cargo.toml')).toEqual(['Cargo.lock']);
  });

  it('returns nothing for an unknown manifest', () => {
    expect(lockfilesFor('requirements.txt')).toEqual([]);
  });
});

describe('classifyRepoType', () => {
  it('is code when code files prevail', () => {
    expect(classifyRepoType(files('README.md', 'src/a.ts', 'src/b.ts', 'package.json'))).toBe(
      'code',
    );
  });

  it('is code on a tie between code and docs', () => {
    expect(classifyRepoType(files('README.md', 'main.py'))).toBe('code');
  });

  it('is docs for notes and a readme', () => {
    expect(classifyRepoType(files('README.md', 'notes/a.md', 'notes/b.md', 'x.json'))).toBe('docs');
  });

  it('is config when config files prevail', () => {
    expect(classifyRepoType(files('README.md', 'a.yml', 'b.yml', 'c.json'))).toBe('config');
  });

  it('is docs for a single html page', () => {
    expect(classifyRepoType(files('index.html', 'style.css', 'README.md'))).toBe('docs');
  });

  it('is docs for an empty tree', () => {
    expect(classifyRepoType([])).toBe('docs');
  });

  it('does not let tooling files turn a small code project into a config one', () => {
    const tree = files(
      'README.md',
      'src/index.ts',
      'test/index.test.ts',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      '.github/workflows/ci.yml',
      'eslint.config.mjs',
    );

    expect(classifyRepoType(tree)).toBe('code');
  });

  it('still sees a repository of real config files as config', () => {
    expect(classifyRepoType(files('README.md', 'a.yml', 'b.yml', 'settings/c.json'))).toBe(
      'config',
    );
  });

  it('does not count vendored files', () => {
    const vendored = Array.from({ length: 50 }, (_, i) => `node_modules/p/f${i}.js`);

    expect(classifyRepoType(files('README.md', 'NOTES.md', ...vendored))).toBe('docs');
  });
});

describe('countCodeFiles', () => {
  it('counts code files outside vendored folders', () => {
    expect(countCodeFiles(files('a.ts', 'b.py', 'README.md', 'node_modules/x/y.js'))).toBe(2);
  });
});

describe('compactFiles', () => {
  it('keeps the files that rules look at and drops the rest', () => {
    const kept = compactFiles(
      files(
        'README.md',
        'LICENSE',
        '.gitignore',
        'src/a.ts',
        'src/b.ts',
        'package.json',
        'docs/guide.md',
      ),
    ).map((file) => file.path);

    expect(kept).toEqual(['README.md', 'LICENSE', '.gitignore', 'package.json']);
  });

  it('keeps file sizes', () => {
    expect(compactFiles([{ path: 'README.md', size: 700 }])).toEqual([
      { path: 'README.md', size: 700 },
    ]);
  });

  it('limits the number of test paths', () => {
    const tests = Array.from({ length: 100 }, (_, i) => `test/t${i}.test.ts`);

    expect(compactFiles(files(...tests))).toHaveLength(20);
  });

  it('limits the number of committed node_modules paths but keeps some as proof', () => {
    const modules = Array.from({ length: 1000 }, (_, i) => `node_modules/p/f${i}.js`);

    const kept = compactFiles(files(...modules));

    expect(kept).toHaveLength(5);
    expect(kept[0]?.path.startsWith('node_modules/')).toBe(true);
  });

  it('keeps workflow files and secret-looking paths', () => {
    const kept = compactFiles(files('.github/workflows/ci.yml', '.env', 'src/x.ts')).map(
      (file) => file.path,
    );

    expect(kept).toEqual(['.github/workflows/ci.yml', '.env']);
  });
});
