import { CODE_EXTENSIONS, CONFIG_EXTENSIONS, DOC_EXTENSIONS } from './config.js';
import type { FileEntry, RepoType } from './types.js';

const MAX_KEPT_TEST_PATHS = 20;
const MAX_KEPT_ARTIFACT_PATHS = 5;

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');

  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export const isVendoredPath = (path: string): boolean =>
  /(^|\/)(node_modules|vendor|dist|build|\.git)\//.test(path);

export const isCommittedArtifact = (path: string): boolean =>
  /(^|\/)(node_modules|dist)\//.test(path);

export const isReadme = (path: string): boolean => /^readme(\.[^/]*)?$/i.test(path);

export const isLicense = (path: string): boolean =>
  /^(license|licence|copying)(\.[^/]*)?$/i.test(path);

export const isContributing = (path: string): boolean =>
  /^(\.github\/)?contributing(\.[^/]*)?$/i.test(path);

export const isCodeOfConduct = (path: string): boolean =>
  /^(\.github\/)?code_of_conduct(\.[^/]*)?$/i.test(path);

export const isIssueOrPullRequestTemplate = (path: string): boolean =>
  /^\.github\/(issue_template\/|issue_template\.|pull_request_template)/i.test(path) ||
  /^pull_request_template(\.[^/]*)?$/i.test(path);

export const isWorkflowFile = (path: string): boolean =>
  /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(path);

export const isGitignore = (path: string): boolean => path === '.gitignore';

export function isTestPath(path: string): boolean {
  if (isVendoredPath(path)) {
    return false;
  }

  return (
    /(^|\/)(test|tests|__tests__|spec|specs)\//i.test(path) ||
    /\.(test|spec)\.[a-z]+$/i.test(path) ||
    /(^|\/)test_[^/]+\.py$/.test(path) ||
    /_test\.(go|py|rb)$/.test(path) ||
    /(Test|Tests)\.(java|kt|cs)$/.test(path)
  );
}

const LOCKFILES_BY_MANIFEST: Record<string, string[]> = {
  'package.json': [
    'package-lock.json',
    'npm-shrinkwrap.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    'bun.lock',
    'bun.lockb',
  ],
  'pyproject.toml': ['poetry.lock', 'uv.lock', 'pdm.lock', 'Pipfile.lock'],
  Pipfile: ['Pipfile.lock'],
  'Cargo.toml': ['Cargo.lock'],
  'go.mod': ['go.sum'],
  'composer.json': ['composer.lock'],
  Gemfile: ['Gemfile.lock'],
};

export const MANIFESTS = Object.keys(LOCKFILES_BY_MANIFEST);

export function lockfilesFor(manifest: string): string[] {
  return LOCKFILES_BY_MANIFEST[manifest] ?? [];
}

export const isRootManifestOrLock = (path: string): boolean =>
  !path.includes('/') &&
  (MANIFESTS.includes(path) ||
    Object.values(LOCKFILES_BY_MANIFEST).some((names) => names.includes(path)));

const ENV_TEMPLATES = /\.(example|sample|template|dist)$/i;

export function isSecretPath(path: string): boolean {
  if (isVendoredPath(path)) {
    return false;
  }

  const name = baseName(path);

  if (name === '.env' || (name.startsWith('.env.') && !ENV_TEMPLATES.test(name))) {
    return true;
  }

  return /\.(pem|key|p12|pfx)$/i.test(name) || /^id_(rsa|dsa|ecdsa|ed25519)$/.test(name);
}

// Files that every project has next to its real content. They must not make a code project look like a config one.
function isToolingFile(path: string): boolean {
  const name = baseName(path);

  return (
    path.startsWith('.github/') ||
    MANIFESTS.includes(name) ||
    Object.values(LOCKFILES_BY_MANIFEST).some((names) => names.includes(name)) ||
    /^(tsconfig|jsconfig)[^/]*\.json$/.test(name) ||
    /^\.?(eslintrc|prettierrc|babelrc|editorconfig)/.test(name) ||
    /^(eslint|prettier|vitest|vite|jest|webpack|rollup)\.config\./.test(name)
  );
}

export function classifyRepoType(files: FileEntry[]): RepoType {
  let code = 0;
  let docs = 0;
  let config = 0;

  for (const file of files) {
    if (isVendoredPath(file.path)) {
      continue;
    }

    const extension = extensionOf(file.path);

    if (CODE_EXTENSIONS.has(extension)) {
      code += 1;
    } else if (DOC_EXTENSIONS.has(extension)) {
      docs += 1;
    } else if (CONFIG_EXTENSIONS.has(extension) && !isToolingFile(file.path)) {
      config += 1;
    }
  }

  if (code > 0 && code >= docs && code >= config) {
    return 'code';
  }

  return config > docs ? 'config' : 'docs';
}

export function countCodeFiles(files: FileEntry[]): number {
  return files.filter(
    (file) => !isVendoredPath(file.path) && CODE_EXTENSIONS.has(extensionOf(file.path)),
  ).length;
}

function isRelevant(path: string): boolean {
  return (
    isReadme(path) ||
    isLicense(path) ||
    isContributing(path) ||
    isCodeOfConduct(path) ||
    isIssueOrPullRequestTemplate(path) ||
    isWorkflowFile(path) ||
    isGitignore(path) ||
    isRootManifestOrLock(path) ||
    isSecretPath(path) ||
    isCommittedArtifact(path)
  );
}

// Keeps only the paths the rules can look at, so a snapshot does not carry the whole tree.
export function compactFiles(files: FileEntry[]): FileEntry[] {
  const kept: FileEntry[] = [];
  let keptTests = 0;
  let keptArtifacts = 0;

  for (const file of files) {
    if (isCommittedArtifact(file.path)) {
      if (keptArtifacts < MAX_KEPT_ARTIFACT_PATHS) {
        kept.push(file);
        keptArtifacts += 1;
      }
    } else if (isRelevant(file.path)) {
      kept.push(file);
    } else if (isTestPath(file.path) && keptTests < MAX_KEPT_TEST_PATHS) {
      kept.push(file);
      keptTests += 1;
    }
  }

  return kept;
}
