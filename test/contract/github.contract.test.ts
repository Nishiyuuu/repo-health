import { readFileSync } from 'node:fs';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MemoryCache } from '../../src/github/cache.js';
import { GitHubClient } from '../../src/github/client.js';
import { InvalidLoginError, NotFoundError, RateLimitError } from '../../src/github/errors.js';

const REPOS: unknown = JSON.parse(readFileSync('test/fixtures/repos.json', 'utf-8'));
const REPO_LIST = Array.isArray(REPOS) ? REPOS : [];

const server = setupServer();
const noSleep = async () => {};

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('GitHub contract: users', () => {
  it('sends the headers GitHub asks for', async () => {
    let seen: Headers | undefined;
    server.use(
      http.get('https://api.github.com/users/octocat', ({ request }) => {
        seen = request.headers;
        return HttpResponse.json({ login: 'octocat', id: 1 });
      }),
    );

    await new GitHubClient({ token: 'secret-token' }).getUser('octocat');

    expect(seen?.get('accept')).toBe('application/vnd.github+json');
    expect(seen?.get('x-github-api-version')).toBe('2022-11-28');
    expect(seen?.get('user-agent')).toBe('repo-health');
    expect(seen?.get('authorization')).toBe('Bearer secret-token');
  });

  it('maps 404 to NotFoundError', async () => {
    server.use(
      http.get('https://api.github.com/users/ghost', () =>
        HttpResponse.json({ message: 'Not Found' }, { status: 404 }),
      ),
    );

    await expect(new GitHubClient().getUser('ghost')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('GitHub contract: redirects', () => {
  it('follows a redirect inside api.github.com, as GitHub does for renamed repositories', async () => {
    server.use(
      http.get('https://api.github.com/repos/octocat/old-name', () =>
        HttpResponse.redirect('https://api.github.com/repositories/42', 301),
      ),
      http.get('https://api.github.com/repositories/42', () =>
        HttpResponse.json({ full_name: 'octocat/old-name' }),
      ),
    );

    await expect(new GitHubClient().repoExists('octocat', 'old-name')).resolves.toBe(true);
  });

  it('never sends the token to another host', async () => {
    let reached = false;
    server.use(
      http.get('https://api.github.com/users/octocat', () =>
        HttpResponse.redirect('https://evil.example/steal', 302),
      ),
      http.get('https://evil.example/steal', () => {
        reached = true;

        return HttpResponse.json({ login: 'octocat', id: 1 });
      }),
    );

    await expect(new GitHubClient({ token: 'secret-token' }).getUser('octocat')).rejects.toThrow(
      /another host/,
    );
    expect(reached).toBe(false);
  });

  it('gives up on a redirect loop', async () => {
    server.use(
      http.get('https://api.github.com/users/octocat', () =>
        HttpResponse.redirect('https://api.github.com/users/octocat', 302),
      ),
    );

    await expect(new GitHubClient().getUser('octocat')).rejects.toThrow(/redirect/);
  });

  it('gives up on a redirect without a target', async () => {
    server.use(
      http.get(
        'https://api.github.com/users/octocat',
        () => new HttpResponse(null, { status: 302 }),
      ),
    );

    await expect(new GitHubClient().getUser('octocat')).rejects.toThrow(/redirect/);
  });
});

describe('GitHub contract: another API origin', () => {
  it('talks to the stand-in, and only to it, including through pagination', async () => {
    const origin = 'http://127.0.0.1:4010';
    server.use(
      http.get(`${origin}/users/octocat/repos`, ({ request }) => {
        const page = new URL(request.url).searchParams.get('page');

        return page === '2'
          ? HttpResponse.json(REPO_LIST.slice(2, 3))
          : HttpResponse.json(REPO_LIST.slice(0, 2), {
              headers: { link: `<${origin}/users/octocat/repos?page=2>; rel="next"` },
            });
      }),
    );

    const repos = await new GitHubClient({ apiOrigin: origin }).listRepos('octocat');

    expect(repos).toHaveLength(3);
    await expect(
      new GitHubClient({ apiOrigin: origin }).get('https://api.github.com/users/octocat'),
    ).rejects.toThrow(/Refusing to call a host/);
  });
});

describe('GitHub contract: repository existence', () => {
  it('is true for a repository of that owner, whatever the letter case', async () => {
    server.use(
      http.get('https://api.github.com/repos/octocat/hello', () =>
        HttpResponse.json({ full_name: 'OctoCat/Hello' }),
      ),
    );

    await expect(new GitHubClient().repoExists('octocat', 'hello')).resolves.toBe(true);
  });

  it('is false when GitHub has no such repository', async () => {
    server.use(
      http.get('https://api.github.com/repos/octocat/missing', () =>
        HttpResponse.json({ message: 'Not Found' }, { status: 404 }),
      ),
    );

    await expect(new GitHubClient().repoExists('octocat', 'missing')).resolves.toBe(false);
  });

  it('is false when the repository now belongs to another owner', async () => {
    server.use(
      http.get('https://api.github.com/repos/octocat/moved', () =>
        HttpResponse.json({ full_name: 'someone-else/moved' }),
      ),
    );

    await expect(new GitHubClient().repoExists('octocat', 'moved')).resolves.toBe(false);
  });

  it('does not hide other failures', async () => {
    server.use(
      http.get('https://api.github.com/repos/octocat/limited', () =>
        HttpResponse.json(
          { message: 'API rate limit exceeded' },
          {
            status: 403,
            headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1900000000' },
          },
        ),
      ),
    );

    await expect(new GitHubClient().repoExists('octocat', 'limited')).rejects.toBeInstanceOf(
      RateLimitError,
    );
  });

  it('refuses names that could change the path', async () => {
    const client = new GitHubClient();

    await expect(client.repoExists('octocat', '../users')).rejects.toThrow();
    await expect(client.repoExists('octo/cat', 'hello')).rejects.toBeInstanceOf(InvalidLoginError);
  });
});

describe('GitHub contract: repository list', () => {
  it('follows pagination through the Link header', async () => {
    const secondPage = 'https://api.github.com/user/1/repos?per_page=100&sort=pushed&page=2';
    server.use(
      http.get('https://api.github.com/users/octocat/repos', ({ request }) => {
        const page = new URL(request.url).searchParams.get('page');

        if (page === '2') {
          return HttpResponse.json(REPO_LIST.slice(2));
        }

        return HttpResponse.json(REPO_LIST.slice(0, 2), {
          headers: { link: `<${secondPage}>; rel="next"` },
        });
      }),
      http.get('https://api.github.com/user/1/repos', () => HttpResponse.json(REPO_LIST.slice(2))),
    );

    const repos = await new GitHubClient().listRepos('octocat');

    expect(repos).toHaveLength(REPO_LIST.length);
  });

  it('asks for 100 repos sorted by last push', async () => {
    let search = '';
    server.use(
      http.get('https://api.github.com/users/octocat/repos', ({ request }) => {
        search = new URL(request.url).search;
        return HttpResponse.json([]);
      }),
    );

    await new GitHubClient().listRepos('octocat');

    expect(search).toBe('?per_page=100&sort=pushed');
  });
});

describe('GitHub contract: conditional requests', () => {
  it('uses the cached body when GitHub answers 304', async () => {
    const cache = new MemoryCache();
    const seenEtags: (string | null)[] = [];
    server.use(
      http.get('https://api.github.com/users/octocat/repos', ({ request }) => {
        const etag = request.headers.get('if-none-match');
        seenEtags.push(etag);

        if (etag === '"v1"') {
          return new HttpResponse(null, { status: 304 });
        }

        return HttpResponse.json(REPO_LIST, { headers: { etag: '"v1"' } });
      }),
    );
    const client = new GitHubClient({ cache });

    const first = await client.listRepos('octocat');
    const second = await client.listRepos('octocat');

    expect(seenEtags).toEqual([null, '"v1"']);
    expect(second).toEqual(first);
  });
});

describe('GitHub contract: rate limits', () => {
  it('turns an exhausted primary limit into RateLimitError', async () => {
    server.use(
      http.get('https://api.github.com/users/octocat', () =>
        HttpResponse.json(
          { message: 'API rate limit exceeded' },
          {
            status: 403,
            headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' },
          },
        ),
      ),
    );

    const promise = new GitHubClient().getUser('octocat');

    await expect(promise).rejects.toBeInstanceOf(RateLimitError);
    await expect(promise).rejects.toMatchObject({ resetAt: new Date(1_800_000_000_000) });
  });

  it('does not send a second request after the limit was hit', async () => {
    let calls = 0;
    server.use(
      http.get('https://api.github.com/users/octocat', () => {
        calls += 1;
        return HttpResponse.json(
          { message: 'API rate limit exceeded' },
          {
            status: 403,
            headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '4102444800' },
          },
        );
      }),
    );
    const client = new GitHubClient();

    await expect(client.getUser('octocat')).rejects.toBeInstanceOf(RateLimitError);
    await expect(client.getUser('octocat')).rejects.toBeInstanceOf(RateLimitError);

    expect(calls).toBe(1);
  });
});

describe('GitHub contract: trees', () => {
  it('reads the truncated flag', async () => {
    server.use(
      http.get('https://api.github.com/repos/octocat/big/git/trees/main', ({ request }) => {
        expect(new URL(request.url).searchParams.get('recursive')).toBe('1');
        return HttpResponse.json({
          sha: 'x',
          truncated: true,
          tree: [{ path: 'a', type: 'blob' }],
        });
      }),
    );

    const tree = await new GitHubClient().getTree('octocat', 'big', 'main');

    expect(tree.truncated).toBe(true);
  });
});

describe('GitHub contract: flaky server', () => {
  it('recovers from a 502', async () => {
    let calls = 0;
    server.use(
      http.get('https://api.github.com/users/octocat', () => {
        calls += 1;

        if (calls === 1) {
          return HttpResponse.json({ message: 'Bad Gateway' }, { status: 502 });
        }

        return HttpResponse.json({ login: 'octocat', id: 1 });
      }),
    );

    const user = await new GitHubClient({ sleep: noSleep }).getUser('octocat');

    expect(user.login).toBe('octocat');
    expect(calls).toBe(2);
  });

  it('gives up on a dropped connection after the retries', async () => {
    server.use(http.get('https://api.github.com/users/octocat', () => HttpResponse.error()));

    await expect(new GitHubClient({ sleep: noSleep }).getUser('octocat')).rejects.toMatchObject({
      name: 'NetworkError',
    });
  });
});
