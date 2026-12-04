// Every number that changes a score lives in this file.

export const RULESET_VERSION = 'v1';

export const README_MIN_BYTES = 500;

export const FRESH_PUSH_DAYS = 90;
export const OLD_PUSH_DAYS = 365;

export const ACTIVITY_WINDOW_WEEKS = 26;
export const FULL_ACTIVITY_WEEKS = 13;

export const DEFAULT_MAX_REPOS = 30;

// Profile weight of a repo: 1 for a tiny one, up to 3 for a repo with 50 or more code files.
export const WEIGHT_CODE_FILES_CAP = 50;
export const WEIGHT_MAX_EXTRA = 2;

export const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'java',
  'kt',
  'go',
  'rs',
  'rb',
  'php',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'swift',
  'scala',
  'dart',
  'lua',
  'sh',
  'vue',
  'svelte',
]);

export const DOC_EXTENSIONS = new Set(['md', 'markdown', 'txt', 'pdf', 'rst', 'adoc', 'tex']);

export const CONFIG_EXTENSIONS = new Set(['yml', 'yaml', 'json', 'toml', 'ini', 'cfg', 'xml']);
