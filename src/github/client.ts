import {
  GitHubApiError,
  GitHubError,
  InvalidLoginError,
  NotFoundError,
  RateLimitError,
} from './errors.js';
import { RateLimitGuard } from './guard.js';
import { isValidLogin, isValidRepoName } from '../login.js';
import { parseRateLimit } from './rate-limit.js';
import { parseNextLink } from './link.js';
import type { Metrics } from '../metrics.js';
import { request, type RequestOptions, type RequestResult } from './request.js';

import {
  CommitsSchema,
  FileContentSchema,
  RepoRefSchema,
  ReposSchema,
  TreeSchema,
  UserSchema,
  WorkflowRunsSchema,
  type Repo,
  type Tree,
  type User,
  type WorkflowRun,
} from './schema.js';

const DEFAULT_API_ORIGIN = 'https://api.github.com';
const PER_PAGE = 100;
const DEFAULT_MAX_PAGES = 10;

export type ClientOptions = Omit<RequestOptions, 'allowedOrigin'> & {
  guard?: RateLimitGuard;
  metrics?: Metrics;
  // Only for tests that run against a stand-in for GitHub. Requests, and the redirects that
  // they get, never leave this origin.
  apiOrigin?: string;
};

export class GitHubClient {
  private readonly guard: RateLimitGuard;
  private readonly requestOptions: RequestOptions;
  private readonly metrics: Metrics | undefined;
  private readonly apiOrigin: string;

  constructor(options: ClientOptions = {}) {
    const { guard, metrics, apiOrigin, ...requestOptions } = options;

    this.metrics = metrics;
    this.guard = guard ?? new RateLimitGuard();
    this.apiOrigin = new URL(apiOrigin ?? DEFAULT_API_ORIGIN).origin;
    this.requestOptions = { ...requestOptions, allowedOrigin: this.apiOrigin };
  }

  async get(url: string): Promise<RequestResult> {
    if (new URL(url).origin !== this.apiOrigin) {
      throw new GitHubError(`Refusing to call a host other than ${this.apiOrigin}: ${url}`);
    }

    try {
      this.guard.check();
    } catch (error) {
      this.metrics?.increment('github_requests_total', { outcome: 'blocked' });

      throw error;
    }

    try {
      const result = await request(url, this.requestOptions);
      const rateLimit = parseRateLimit(result.headers);

      this.guard.update(rateLimit);
      this.metrics?.increment('github_requests_total', {
        outcome: result.fromCache ? 'not_modified' : 'ok',
      });

      if (rateLimit !== null) {
        this.metrics?.set('github_rate_limit_remaining', rateLimit.remaining);
      }

      return result;
    } catch (error) {
      if (error instanceof RateLimitError) {
        this.guard.update({ limit: 0, remaining: 0, resetAt: error.resetAt });
        this.metrics?.set('github_rate_limit_remaining', 0);
      }

      this.metrics?.increment('github_requests_total', {
        outcome: error instanceof Error ? error.name : 'error',
      });

      throw error;
    }
  }

  async getUser(login: string): Promise<User> {
    assertValidLogin(login);

    const { body } = await this.get(`${this.apiOrigin}/users/${login}`);
    const parsed = UserSchema.safeParse(body);

    if (!parsed.success) {
      throw new GitHubApiError(200, 'Unexpected shape of the user response');
    }

    return parsed.data;
  }

  // Whether a public repository exists. Its owner is read from the answer, so a repository
  // that was moved to another owner does not count as one of this account.
  async repoExists(owner: string, repo: string): Promise<boolean> {
    assertValidLogin(owner);
    assertValidRepoName(repo);

    try {
      const { body } = await this.get(`${this.apiOrigin}/repos/${owner}/${repo}`);
      const parsed = RepoRefSchema.safeParse(body);

      return (
        parsed.success && parsed.data.full_name.toLowerCase() === `${owner}/${repo}`.toLowerCase()
      );
    } catch (error) {
      if (error instanceof NotFoundError) {
        return false;
      }

      throw error;
    }
  }

  async listRepos(login: string, maxPages = DEFAULT_MAX_PAGES): Promise<Repo[]> {
    assertValidLogin(login);

    const repos: Repo[] = [];
    let url: string | null =
      `${this.apiOrigin}/users/${login}/repos?per_page=${PER_PAGE}&sort=pushed`;

    for (let page = 0; url !== null && page < maxPages; page++) {
      const { body, headers } = await this.get(url);
      const parsed = ReposSchema.safeParse(body);

      if (!parsed.success) {
        throw new GitHubApiError(200, 'Unexpected shape of the repos response');
      }

      repos.push(...parsed.data);
      url = parseNextLink(headers.get('link'), this.apiOrigin);
    }

    return repos;
  }

  async getTree(owner: string, repo: string, ref: string): Promise<Tree> {
    assertValidLogin(owner);
    assertValidRepoName(repo);

    const url = `${this.apiOrigin}/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`;
    const { body } = await this.get(url);
    const parsed = TreeSchema.safeParse(body);

    if (!parsed.success) {
      throw new GitHubApiError(200, 'Unexpected shape of the tree response');
    }

    return parsed.data;
  }

  async getLatestRun(owner: string, repo: string, branch: string): Promise<WorkflowRun | null> {
    assertValidLogin(owner);
    assertValidRepoName(repo);

    const query = `branch=${encodeURIComponent(branch)}&per_page=1`;
    const { body } = await this.get(
      `${this.apiOrigin}/repos/${owner}/${repo}/actions/runs?${query}`,
    );
    const parsed = WorkflowRunsSchema.safeParse(body);

    if (!parsed.success) {
      throw new GitHubApiError(200, 'Unexpected shape of the workflow runs response');
    }

    return parsed.data.workflow_runs[0] ?? null;
  }

  async getFileText(
    owner: string,
    repo: string,
    path: string,
    ref: string,
  ): Promise<string | null> {
    assertValidLogin(owner);
    assertValidRepoName(repo);

    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const url = `${this.apiOrigin}/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`;
    const { body } = await this.get(url);
    const parsed = FileContentSchema.safeParse(body);

    if (!parsed.success || parsed.data.encoding !== 'base64') {
      return null;
    }

    return Buffer.from(parsed.data.content, 'base64').toString('utf-8');
  }

  // Dates of the newest commits (up to 100) since the given moment. An empty repository gives [].
  async getCommitDates(owner: string, repo: string, since: Date): Promise<Date[]> {
    assertValidLogin(owner);
    assertValidRepoName(repo);

    const query = `since=${encodeURIComponent(since.toISOString())}&per_page=100`;

    try {
      const { body } = await this.get(`${this.apiOrigin}/repos/${owner}/${repo}/commits?${query}`);
      const parsed = CommitsSchema.safeParse(body);

      if (!parsed.success) {
        throw new GitHubApiError(200, 'Unexpected shape of the commits response');
      }

      return parsed.data.flatMap((entry) =>
        entry.commit.committer === null ? [] : [new Date(entry.commit.committer.date)],
      );
    } catch (error) {
      if (error instanceof GitHubApiError && error.status === 409) {
        return [];
      }

      throw error;
    }
  }

  // For a tree that GitHub cut short: the root plus a few folders that the rules care about.
  async getPartialTree(
    owner: string,
    repo: string,
    ref: string,
    wantedFolders: string[],
    budget: number,
  ): Promise<Tree> {
    assertValidLogin(owner);
    assertValidRepoName(repo);

    const rootUrl = `${this.apiOrigin}/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}`;
    const root = TreeSchema.safeParse((await this.get(rootUrl)).body);

    if (!root.success) {
      throw new GitHubApiError(200, 'Unexpected shape of the tree response');
    }

    const entries = [...root.data.tree];
    let requests = 0;

    for (const folder of root.data.tree) {
      if (
        folder.type !== 'tree' ||
        folder.sha === undefined ||
        !wantedFolders.includes(folder.path)
      ) {
        continue;
      }

      if (requests >= budget) {
        break;
      }

      requests += 1;
      const url = `${this.apiOrigin}/repos/${owner}/${repo}/git/trees/${folder.sha}?recursive=1`;
      const part = TreeSchema.safeParse((await this.get(url)).body);

      if (!part.success) {
        throw new GitHubApiError(200, 'Unexpected shape of the tree response');
      }

      entries.push(
        ...part.data.tree.map((entry) => ({ ...entry, path: `${folder.path}/${entry.path}` })),
      );
    }

    return { truncated: true, tree: entries };
  }
}

function assertValidRepoName(name: string): void {
  if (!isValidRepoName(name)) {
    throw new InvalidLoginError(name);
  }
}

function assertValidLogin(login: string): void {
  if (!isValidLogin(login)) {
    throw new InvalidLoginError(login);
  }
}
