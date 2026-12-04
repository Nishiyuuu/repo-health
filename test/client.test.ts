import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { GitHubClient } from '../src/github/client.js';
import { Metrics } from '../src/metrics.js';
import {
  GitHubApiError,
  GitHubError,
  InvalidLoginError,
  NotFoundError,
  RateLimitError,
} from '../src/github/errors.js';
import { RateLimitGuard } from '../src/github/guard.js';

const URL_OK = 'https://api.github.com/users/octocat';
const NOW = new Date('2026-12-04T11:00:00Z').getTime();
const RESET_SECONDS = Math.floor(new Date('2026-12-04T12:00:00Z').getTime() / 1000);

function rateLimitHeaders(remaining: number): Record<string, string> {
  return {
    'x-ratelimit-limit': '5000',
    'x-ratelimit-remaining': String(remaining),
    'x-ratelimit-reset': String(RESET_SECONDS),
  };
}

function makeClient(responses: Response[]) {
  let calls = 0;

  const fetchFn: typeof fetch = async () => {
    const response = responses[calls];
    calls += 1;

    if (response === undefined) {
      throw new Error('no more fake responses');
    }

    return response;
  };

  const guard = new RateLimitGuard({ threshold: 50, now: () => NOW });
  const client = new GitHubClient({ fetchFn, guard, retries: 0 });

  return { client, callCount: () => calls };
}

function ok(headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ login: 'octocat' }), { status: 200, headers });
}

describe('GitHubClient.get', () => {
  it('returns the response body', async () => {
    const { client } = makeClient([ok()]);

    const result = await client.get(URL_OK);

    expect(result.body).toEqual({ login: 'octocat' });
  });

  it('refuses hosts other than api.github.com without calling fetch', async () => {
    const { client, callCount } = makeClient([ok()]);

    await expect(client.get('https://evil.example/users/octocat')).rejects.toBeInstanceOf(
      GitHubError,
    );
    expect(callCount()).toBe(0);
  });

  it('stops calling GitHub once the remaining budget is below the threshold', async () => {
    const { client, callCount } = makeClient([ok(rateLimitHeaders(10)), ok()]);

    await client.get(URL_OK);

    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);
    expect(callCount()).toBe(1);
  });

  it('keeps going while the budget is fine', async () => {
    const { client, callCount } = makeClient([ok(rateLimitHeaders(4000)), ok()]);

    await client.get(URL_OK);
    await client.get(URL_OK);

    expect(callCount()).toBe(2);
  });

  it('remembers a rate limit answer and does not call GitHub again', async () => {
    const limited = new Response('{}', {
      status: 403,
      headers: rateLimitHeaders(0),
    });
    const { client, callCount } = makeClient([limited, ok()]);

    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);
    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);
    expect(callCount()).toBe(1);
  });
});

const REPOS: unknown = JSON.parse(readFileSync('test/fixtures/repos.json', 'utf-8'));

function jsonResponse(body: unknown, headers: Record<string, string> = {}, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function makeRoutedClient(routes: Record<string, () => Response>) {
  const urls: string[] = [];

  const fetchFn: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    const route = routes[url];

    if (route === undefined) {
      throw new Error(`unexpected url: ${url}`);
    }

    return route();
  };

  return { client: new GitHubClient({ fetchFn, retries: 0 }), urls };
}

describe('GitHubClient.getUser', () => {
  it('returns login and id', async () => {
    const { client } = makeRoutedClient({
      'https://api.github.com/users/octocat': () => jsonResponse({ login: 'octocat', id: 583231 }),
    });

    expect(await client.getUser('octocat')).toEqual({ login: 'octocat', id: 583231 });
  });

  it('throws NotFoundError for an unknown user', async () => {
    const { client } = makeRoutedClient({
      'https://api.github.com/users/ghost': () => jsonResponse({ message: 'Not Found' }, {}, 404),
    });

    await expect(client.getUser('ghost')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects a bad login before any request', async () => {
    const { client, urls } = makeRoutedClient({});

    await expect(client.getUser('../etc/passwd')).rejects.toBeInstanceOf(InvalidLoginError);
    expect(urls).toEqual([]);
  });

  it('rejects a response of the wrong shape', async () => {
    const { client } = makeRoutedClient({
      'https://api.github.com/users/octocat': () => jsonResponse({ login: 42 }),
    });

    await expect(client.getUser('octocat')).rejects.toBeInstanceOf(GitHubApiError);
  });
});

describe('GitHubClient.listRepos', () => {
  const FIRST = 'https://api.github.com/users/octocat/repos?per_page=100&sort=pushed';
  const SECOND = 'https://api.github.com/user/583231/repos?per_page=100&sort=pushed&page=2';
  const FIRST_PAGE = Array.isArray(REPOS) ? REPOS.slice(0, 2) : [];
  const SECOND_PAGE = Array.isArray(REPOS) ? REPOS.slice(2) : [];

  it('returns the repos of a single page', async () => {
    const { client, urls } = makeRoutedClient({ [FIRST]: () => jsonResponse(REPOS) });

    const repos = await client.listRepos('octocat');

    expect(repos).toHaveLength(3);
    expect(urls).toEqual([FIRST]);
  });

  it('follows the Link header to the next page', async () => {
    const { client, urls } = makeRoutedClient({
      [FIRST]: () => jsonResponse(FIRST_PAGE, { link: `<${SECOND}>; rel="next"` }),
      [SECOND]: () => jsonResponse(SECOND_PAGE),
    });

    const repos = await client.listRepos('octocat');

    expect(repos).toHaveLength(3);
    expect(urls).toEqual([FIRST, SECOND]);
  });

  it('ignores a next link that points to another host', async () => {
    const { client, urls } = makeRoutedClient({
      [FIRST]: () =>
        jsonResponse(FIRST_PAGE, { link: '<https://evil.example/repos?page=2>; rel="next"' }),
    });

    const repos = await client.listRepos('octocat');

    expect(repos).toHaveLength(2);
    expect(urls).toEqual([FIRST]);
  });

  it('stops at the page limit', async () => {
    const { client, urls } = makeRoutedClient({
      [FIRST]: () => jsonResponse(FIRST_PAGE, { link: `<${SECOND}>; rel="next"` }),
      [SECOND]: () => jsonResponse(SECOND_PAGE, { link: `<${SECOND}>; rel="next"` }),
    });

    const repos = await client.listRepos('octocat', 2);

    expect(repos).toHaveLength(3);
    expect(urls).toHaveLength(2);
  });

  it('rejects a page of the wrong shape', async () => {
    const { client } = makeRoutedClient({ [FIRST]: () => jsonResponse([{ name: 1 }]) });

    await expect(client.listRepos('octocat')).rejects.toBeInstanceOf(GitHubApiError);
  });

  it('rejects a bad login before any request', async () => {
    const { client, urls } = makeRoutedClient({});

    await expect(client.listRepos('a b')).rejects.toBeInstanceOf(InvalidLoginError);
    expect(urls).toEqual([]);
  });
});

describe('GitHubClient.getTree', () => {
  const TREE_URL = 'https://api.github.com/repos/octocat/hello/git/trees/main?recursive=1';

  it('returns the files and the truncated flag', async () => {
    const { client } = makeRoutedClient({
      [TREE_URL]: () =>
        jsonResponse({
          sha: 'abc',
          truncated: false,
          tree: [
            { path: 'README.md', type: 'blob', size: 812 },
            { path: 'src', type: 'tree' },
          ],
        }),
    });

    const tree = await client.getTree('octocat', 'hello', 'main');

    expect(tree.truncated).toBe(false);
    expect(tree.tree.map((entry) => entry.path)).toEqual(['README.md', 'src']);
    expect(tree.tree[0]?.size).toBe(812);
  });

  it('encodes the branch name', async () => {
    const { client, urls } = makeRoutedClient({
      'https://api.github.com/repos/octocat/hello/git/trees/feature%2Fx?recursive=1': () =>
        jsonResponse({ truncated: true, tree: [] }),
    });

    const tree = await client.getTree('octocat', 'hello', 'feature/x');

    expect(tree.truncated).toBe(true);
    expect(urls).toHaveLength(1);
  });

  it('rejects a repo name that could change the path', async () => {
    const { client, urls } = makeRoutedClient({});

    await expect(client.getTree('octocat', '../admin', 'main')).rejects.toBeInstanceOf(
      InvalidLoginError,
    );
    expect(urls).toEqual([]);
  });

  it('rejects a response of the wrong shape', async () => {
    const { client } = makeRoutedClient({ [TREE_URL]: () => jsonResponse({ tree: 'nope' }) });

    await expect(client.getTree('octocat', 'hello', 'main')).rejects.toBeInstanceOf(GitHubApiError);
  });
});

describe('GitHubClient.getLatestRun', () => {
  const RUNS_URL = 'https://api.github.com/repos/octocat/hello/actions/runs?branch=main&per_page=1';
  const RUN = {
    status: 'completed',
    conclusion: 'success',
    head_branch: 'main',
    created_at: '2026-12-01T10:00:00Z',
  };

  it('returns the newest run', async () => {
    const { client } = makeRoutedClient({
      [RUNS_URL]: () => jsonResponse({ total_count: 1, workflow_runs: [RUN] }),
    });

    expect(await client.getLatestRun('octocat', 'hello', 'main')).toEqual(RUN);
  });

  it('returns null when the repo has no runs', async () => {
    const { client } = makeRoutedClient({
      [RUNS_URL]: () => jsonResponse({ total_count: 0, workflow_runs: [] }),
    });

    expect(await client.getLatestRun('octocat', 'hello', 'main')).toBeNull();
  });

  it('rejects a response of the wrong shape', async () => {
    const { client } = makeRoutedClient({ [RUNS_URL]: () => jsonResponse({ workflow_runs: 5 }) });

    await expect(client.getLatestRun('octocat', 'hello', 'main')).rejects.toBeInstanceOf(
      GitHubApiError,
    );
  });
});

describe('GitHubClient.getFileText', () => {
  const FILE_URL =
    'https://api.github.com/repos/octocat/hello/contents/.github/workflows/ci.yml?ref=main';
  const text = 'steps:\n  - run: npm test\n';

  it('decodes a base64 file', async () => {
    const { client } = makeRoutedClient({
      [FILE_URL]: () =>
        jsonResponse({
          type: 'file',
          encoding: 'base64',
          content: Buffer.from(text).toString('base64'),
        }),
    });

    expect(await client.getFileText('octocat', 'hello', '.github/workflows/ci.yml', 'main')).toBe(
      text,
    );
  });

  it('returns null for something that is not a file', async () => {
    const { client } = makeRoutedClient({ [FILE_URL]: () => jsonResponse([{ name: 'a' }]) });

    expect(
      await client.getFileText('octocat', 'hello', '.github/workflows/ci.yml', 'main'),
    ).toBeNull();
  });

  it('returns null when the content is not base64', async () => {
    const { client } = makeRoutedClient({
      [FILE_URL]: () => jsonResponse({ type: 'file', encoding: 'none', content: '' }),
    });

    expect(
      await client.getFileText('octocat', 'hello', '.github/workflows/ci.yml', 'main'),
    ).toBeNull();
  });

  it('encodes each part of the path', async () => {
    const { client, urls } = makeRoutedClient({
      'https://api.github.com/repos/octocat/hello/contents/a%20b/c%23d.yml?ref=main': () =>
        jsonResponse({ type: 'file', encoding: 'base64', content: '' }),
    });

    await client.getFileText('octocat', 'hello', 'a b/c#d.yml', 'main');

    expect(urls).toHaveLength(1);
  });
});

describe('GitHubClient.getCommitDates', () => {
  const SINCE = new Date('2026-06-01T00:00:00Z');
  const URL_COMMITS =
    'https://api.github.com/repos/octocat/hello/commits?since=2026-06-01T00%3A00%3A00.000Z&per_page=100';

  it('returns the commit dates', async () => {
    const { client } = makeRoutedClient({
      [URL_COMMITS]: () =>
        jsonResponse([
          { commit: { committer: { date: '2026-11-30T10:00:00Z' } } },
          { commit: { committer: null } },
          { commit: { committer: { date: '2026-11-01T10:00:00Z' } } },
        ]),
    });

    const dates = await client.getCommitDates('octocat', 'hello', SINCE);

    expect(dates.map((date) => date.toISOString())).toEqual([
      '2026-11-30T10:00:00.000Z',
      '2026-11-01T10:00:00.000Z',
    ]);
  });

  it('returns an empty list for an empty repository', async () => {
    const { client } = makeRoutedClient({
      [URL_COMMITS]: () => jsonResponse({ message: 'Git Repository is empty.' }, {}, 409),
    });

    expect(await client.getCommitDates('octocat', 'hello', SINCE)).toEqual([]);
  });

  it('passes other errors on', async () => {
    const { client } = makeRoutedClient({
      [URL_COMMITS]: () => jsonResponse({ message: 'Not Found' }, {}, 404),
    });

    await expect(client.getCommitDates('octocat', 'hello', SINCE)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('GitHubClient.getPartialTree', () => {
  const ROOT = 'https://api.github.com/repos/octocat/big/git/trees/main';

  function rootBody() {
    return {
      truncated: false,
      tree: [
        { path: 'README.md', type: 'blob', size: 900 },
        { path: '.github', type: 'tree', sha: 'sha-github' },
        { path: 'test', type: 'tree', sha: 'sha-test' },
        { path: 'src', type: 'tree', sha: 'sha-src' },
      ],
    };
  }

  it('reads the root and only the wanted folders', async () => {
    const { client, urls } = makeRoutedClient({
      [ROOT]: () => jsonResponse(rootBody()),
      'https://api.github.com/repos/octocat/big/git/trees/sha-github?recursive=1': () =>
        jsonResponse({ truncated: false, tree: [{ path: 'workflows/ci.yml', type: 'blob' }] }),
      'https://api.github.com/repos/octocat/big/git/trees/sha-test?recursive=1': () =>
        jsonResponse({ truncated: false, tree: [{ path: 'a.test.ts', type: 'blob' }] }),
    });

    const tree = await client.getPartialTree('octocat', 'big', 'main', ['.github', 'test'], 5);

    expect(tree.truncated).toBe(true);
    expect(tree.tree.map((entry) => entry.path)).toEqual([
      'README.md',
      '.github',
      'test',
      'src',
      '.github/workflows/ci.yml',
      'test/a.test.ts',
    ]);
    expect(urls).toHaveLength(3);
  });

  it('stops when the request budget is used up', async () => {
    const { client, urls } = makeRoutedClient({
      [ROOT]: () => jsonResponse(rootBody()),
      'https://api.github.com/repos/octocat/big/git/trees/sha-github?recursive=1': () =>
        jsonResponse({ truncated: false, tree: [] }),
    });

    await client.getPartialTree('octocat', 'big', 'main', ['.github', 'test'], 1);

    expect(urls).toHaveLength(2);
  });
});

describe('GitHubClient metrics', () => {
  function metricClient(responses: Response[]) {
    let calls = 0;
    const fetchFn: typeof fetch = async () => {
      const response = responses[calls];
      calls += 1;

      if (response === undefined) {
        throw new Error('no more fake responses');
      }

      return response;
    };
    const metrics = new Metrics();
    const guard = new RateLimitGuard({ threshold: 50, now: () => NOW });

    return { client: new GitHubClient({ fetchFn, guard, metrics, retries: 0 }), metrics };
  }

  it('counts successful requests and records the remaining budget', async () => {
    const { client, metrics } = metricClient([ok(rateLimitHeaders(4321))]);

    await client.get(URL_OK);

    expect(metrics.value('github_requests_total', { outcome: 'ok' })).toBe(1);
    expect(metrics.value('github_rate_limit_remaining')).toBe(4321);
  });

  it('counts failures by the kind of error', async () => {
    const { client, metrics } = metricClient([jsonResponse({ message: 'Not Found' }, {}, 404)]);

    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(NotFoundError);

    expect(metrics.value('github_requests_total', { outcome: 'NotFoundError' })).toBe(1);
  });

  it('counts requests that the guard stopped', async () => {
    const { client, metrics } = metricClient([ok(rateLimitHeaders(3))]);

    await client.get(URL_OK);
    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);

    expect(metrics.value('github_requests_total', { outcome: 'blocked' })).toBe(1);
  });

  it('sets the remaining budget to zero when GitHub says the limit is used up', async () => {
    const limited = new Response('{}', { status: 403, headers: rateLimitHeaders(0) });
    const { client, metrics } = metricClient([limited]);

    await expect(client.get(URL_OK)).rejects.toBeInstanceOf(RateLimitError);

    expect(metrics.value('github_rate_limit_remaining')).toBe(0);
  });
});
