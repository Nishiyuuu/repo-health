// A made-up GitHub account. Only file names, sizes and a few facts are listed here: the real
// scoring rules of Repo Health run on them, so every score, evidence line and fix is computed.

export type DemoFile = string | readonly [path: string, size: number];

export type DemoRepo = {
  id: number;
  name: string;
  description: string | null;
  language: string | null;
  topics: string[];
  isFork: boolean;
  isArchived: boolean;
  isEmpty: boolean;
  pushedDaysAgo: number | null;
  files: DemoFile[];
  // Files that were added after the earlier run shown in the history.
  laterFiles: DemoFile[];
  latestRun?: { status: string | null; conclusion: string | null } | null;
  workflowTexts?: string[];
  activeWeeks?: number;
  earlierActiveWeeks?: number;
};

function many(folder: string, names: string[], extension: string): string[] {
  return names.map((name) => `${folder}/${name}.${extension}`);
}

const NODE_CI = `name: CI
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: npm ci
      - run: npm test
      - run: npm run build
`;

export const DEMO_REPOS: DemoRepo[] = [
  {
    id: 101,
    name: 'api-gateway',
    description: 'A small API gateway with rate limiting and request logging',
    language: 'TypeScript',
    topics: ['api', 'gateway', 'typescript'],
    isFork: false,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 6,
    files: [
      ['README.md', 4200],
      'LICENSE',
      '.gitignore',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      '.github/workflows/ci.yml',
      '.github/ISSUE_TEMPLATE/bug.md',
      'CONTRIBUTING.md',
      ...many(
        'src',
        ['server', 'router', 'limiter', 'logger', 'config', 'auth', 'proxy', 'errors', 'health'],
        'ts',
      ),
      ...many('src/middleware', ['cors', 'headers', 'metrics', 'timeout'], 'ts'),
      ...many('test', ['router', 'limiter', 'auth', 'proxy'], 'test.ts'),
    ],
    laterFiles: ['.github/ISSUE_TEMPLATE/bug.md', 'CONTRIBUTING.md'],
    latestRun: { status: 'completed', conclusion: 'success' },
    workflowTexts: [NODE_CI],
    activeWeeks: 18,
    earlierActiveWeeks: 11,
  },
  {
    id: 102,
    name: 'weather-cli',
    description: 'Weather forecast in the terminal',
    language: 'Python',
    topics: ['cli', 'weather'],
    isFork: false,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 41,
    files: [
      ['README.md', 900],
      'LICENSE',
      '.gitignore',
      'pyproject.toml',
      ...many('weather', ['cli', 'client', 'format', 'cache'], 'py'),
      'tests/test_format.py',
      'tests/test_client.py',
    ],
    laterFiles: ['tests/test_client.py'],
    activeWeeks: 6,
    earlierActiveWeeks: 3,
  },
  {
    id: 103,
    name: 'portfolio-site',
    description: null,
    language: 'JavaScript',
    topics: [],
    isFork: false,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 19,
    files: [
      ['README.md', 260],
      'package.json',
      'package-lock.json',
      'index.html',
      ...many('src', ['main', 'App', 'Header', 'Projects', 'Contact'], 'jsx'),
      'src/styles.css',
    ],
    laterFiles: [],
    activeWeeks: 4,
    earlierActiveWeeks: 4,
  },
  {
    id: 104,
    name: 'shopping-list',
    description: 'A shared shopping list that works offline',
    language: 'TypeScript',
    topics: ['pwa', 'react'],
    isFork: false,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 75,
    files: [
      ['README.md', 1800],
      '.gitignore',
      'package.json',
      'pnpm-lock.yaml',
      '.github/workflows/build.yml',
      ...many('src', ['main', 'App', 'List', 'Item', 'store', 'sync', 'offline'], 'tsx'),
      'src/store.test.ts',
    ],
    laterFiles: ['src/store.test.ts'],
    latestRun: { status: 'completed', conclusion: 'failure' },
    workflowTexts: [
      'name: Build\non: push\njobs:\n  build:\n    steps:\n      - run: pnpm build\n',
    ],
    activeWeeks: 9,
    earlierActiveWeeks: 9,
  },
  {
    id: 105,
    name: 'recipe-book',
    description: 'Family recipes in plain Markdown',
    language: null,
    topics: ['recipes'],
    isFork: false,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 120,
    files: [
      ['README.md', 700],
      'LICENSE',
      ...many('recipes', ['borscht', 'pierogi', 'shakshuka', 'pancakes', 'soup', 'bread'], 'md'),
    ],
    laterFiles: [],
    activeWeeks: 2,
    earlierActiveWeeks: 2,
  },
  {
    id: 106,
    name: 'dotfiles',
    description: 'My editor and shell settings',
    language: null,
    topics: [],
    isFork: false,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 210,
    files: [
      ['README.md', 320],
      '.gitignore',
      ...many('config', ['editor', 'git', 'terminal', 'shell'], 'toml'),
      'config/keys.json',
    ],
    laterFiles: [],
    activeWeeks: 1,
    earlierActiveWeeks: 1,
  },
  {
    id: 107,
    name: 'tictactoe-old',
    description: null,
    language: 'JavaScript',
    topics: [],
    isFork: false,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 540,
    files: [
      '.env',
      'index.html',
      'script.js',
      'style.css',
      'node_modules/left-pad/index.js',
      'node_modules/left-pad/package.json',
    ],
    laterFiles: [],
    activeWeeks: 0,
    earlierActiveWeeks: 0,
  },
  {
    id: 108,
    name: 'react',
    description: 'The library for web and native user interfaces',
    language: 'JavaScript',
    topics: ['react', 'javascript'],
    isFork: true,
    isArchived: false,
    isEmpty: false,
    pushedDaysAgo: 30,
    files: [
      ['README.md', 6000],
      'LICENSE',
      '.gitignore',
      'package.json',
      'yarn.lock',
      '.github/workflows/runtime_build.yml',
      ...many('packages/react/src', ['React', 'ReactHooks', 'ReactContext', 'ReactChildren'], 'js'),
      ...many('packages/react/src/__tests__', ['ReactChildren', 'ReactHooks'], 'js'),
    ],
    laterFiles: [],
    latestRun: { status: 'completed', conclusion: 'success' },
    workflowTexts: ['name: Build\njobs:\n  test:\n    steps:\n      - run: yarn test\n'],
    activeWeeks: 3,
    earlierActiveWeeks: 3,
  },
  {
    id: 109,
    name: 'legacy-site',
    description: 'The first version of my site',
    language: 'HTML',
    topics: [],
    isFork: false,
    isArchived: true,
    isEmpty: false,
    pushedDaysAgo: 900,
    files: [['README.md', 100], 'index.html'],
    laterFiles: [],
    activeWeeks: 0,
    earlierActiveWeeks: 0,
  },
  {
    id: 110,
    name: 'sandbox',
    description: null,
    language: null,
    topics: [],
    isFork: false,
    isArchived: false,
    isEmpty: true,
    pushedDaysAgo: null,
    files: [],
    laterFiles: [],
  },
];
