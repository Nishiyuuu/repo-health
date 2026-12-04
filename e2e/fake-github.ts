import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

// A small stand-in for the parts of the GitHub API that the service calls, so that the
// end-to-end tests run against the real API, worker and database without the internet.

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const DELAY_MS = Number(process.env.FAKE_GITHUB_DELAY_MS ?? 250);

type Entry = { path: string; type: 'blob' | 'tree'; size?: number; sha: string };
type FakeRepo = {
  name: string;
  fork: boolean;
  archived: boolean;
  description: string | null;
  language: string | null;
  topics: string[];
  pushedAt: Date;
  files: Entry[];
  workflow: string | null;
  commitWeeksAgo: number[];
};

const blob = (path: string, size: number): Entry => ({ path, type: 'blob', size, sha: path });

const now = Date.now();
const OWNER = 'demo-user';

const repos: FakeRepo[] = [
  {
    name: 'alpha',
    fork: false,
    archived: false,
    description: 'A small service with tests and CI',
    language: 'TypeScript',
    topics: ['nodejs', 'api'],
    pushedAt: new Date(now - 2 * DAY_MS),
    files: [
      blob('README.md', 2600),
      blob('LICENSE', 1070),
      blob('.gitignore', 40),
      blob('package.json', 700),
      blob('src/index.ts', 900),
      blob('src/util.ts', 400),
      blob('test/index.test.ts', 500),
      blob('.github/workflows/ci.yml', 300),
    ],
    workflow:
      'name: CI\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n',
    commitWeeksAgo: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  },
  {
    name: 'beta',
    fork: false,
    archived: false,
    description: null,
    language: 'Python',
    topics: [],
    pushedAt: new Date(now - 400 * DAY_MS),
    files: [blob('main.py', 300)],
    workflow: null,
    commitWeeksAgo: [],
  },
  {
    name: 'borrowed',
    fork: true,
    archived: false,
    description: 'A fork of something else',
    language: 'Go',
    topics: [],
    pushedAt: new Date(now - 30 * DAY_MS),
    files: [blob('README.md', 100)],
    workflow: null,
    commitWeeksAgo: [],
  },
];

// Repositories that a test adds while it runs, for example to prove ownership.
const extraRepos = new Set<string>();

function send(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): void {
  const text = JSON.stringify(body);
  const etag = `"${Buffer.from(text).length}-${text.length % 997}"`;
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-ratelimit-limit': '5000',
    'x-ratelimit-remaining': '4900',
    'x-ratelimit-reset': String(Math.floor(now / 1000) + 3600),
    ...extra,
  };

  if (status === 200) {
    headers.etag = etag;

    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304, headers);
      response.end();
      return;
    }
  }

  response.writeHead(status, headers);
  response.end(text);
}

const notFound = (request: IncomingMessage, response: ServerResponse): void =>
  send(request, response, 404, { message: 'Not Found' });

function repoJson(repo: FakeRepo) {
  return {
    name: repo.name,
    full_name: `${OWNER}/${repo.name}`,
    fork: repo.fork,
    archived: repo.archived,
    default_branch: 'main',
    pushed_at: repo.pushedAt.toISOString(),
    description: repo.description,
    topics: repo.topics,
    language: repo.language,
    size: 100,
  };
}

function route(request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (url.pathname === '/__health') {
    response.writeHead(200).end('ok');
    return;
  }

  if (request.method === 'POST' && parts[0] === '__control' && parts[1] === 'repos' && parts[2]) {
    extraRepos.add(decodeURIComponent(parts[2]).toLowerCase());
    response.writeHead(204).end();
    return;
  }

  if (parts[0] === 'users' && parts[1] === OWNER && parts.length === 2) {
    send(request, response, 200, { login: OWNER, id: 4242 });
    return;
  }

  if (parts[0] === 'users' && parts[1] === OWNER && parts[2] === 'repos') {
    send(request, response, 200, repos.map(repoJson));
    return;
  }

  if (parts[0] !== 'repos' || parts[1] !== OWNER || parts[2] === undefined) {
    notFound(request, response);
    return;
  }

  const name = parts[2];
  const found = repos.find((repo) => repo.name === name);

  if (parts.length === 3) {
    if (found !== undefined) {
      send(request, response, 200, { full_name: `${OWNER}/${name}` });
    } else if (extraRepos.has(name.toLowerCase())) {
      send(request, response, 200, { full_name: `${OWNER}/${name}` });
    } else {
      notFound(request, response);
    }

    return;
  }

  if (found === undefined) {
    notFound(request, response);
    return;
  }

  const section = parts[3];

  if (section === 'git' && parts[4] === 'trees') {
    send(request, response, 200, { truncated: false, tree: found.files });
  } else if (section === 'actions' && parts[4] === 'runs') {
    const runs =
      found.workflow === null
        ? []
        : [
            {
              status: 'completed',
              conclusion: 'success',
              head_branch: 'main',
              created_at: new Date(now - DAY_MS).toISOString(),
            },
          ];
    send(request, response, 200, { workflow_runs: runs });
  } else if (section === 'contents' && found.workflow !== null) {
    send(request, response, 200, {
      type: 'file',
      encoding: 'base64',
      content: Buffer.from(found.workflow).toString('base64'),
    });
  } else if (section === 'commits') {
    send(
      request,
      response,
      200,
      found.commitWeeksAgo.map((weeks) => ({
        commit: { committer: { date: new Date(now - weeks * WEEK_MS - DAY_MS / 2).toISOString() } },
      })),
    );
  } else {
    notFound(request, response);
  }
}

const port = Number(process.env.FAKE_GITHUB_PORT ?? 4010);

createServer((request, response) => {
  const delay = request.url === '/__health' ? 0 : DELAY_MS;

  setTimeout(() => route(request, response), delay);
}).listen(port, '127.0.0.1', () => {
  console.log(`fake GitHub on http://127.0.0.1:${port}`);
});
