import { GitHubApiError, GitHubError, InvalidLoginError, RateLimitError } from './errors.js';
import { RateLimitGuard } from './guard.js';
import { isValidLogin, isValidRepoName } from '../login.js';
import { parseRateLimit } from './rate-limit.js';
import { parseNextLink } from './link.js';
import { request, type RequestOptions, type RequestResult } from './request.js';

import {
  ReposSchema,
  TreeSchema,
  UserSchema,
  WorkflowRunsSchema,
  type Repo,
  type Tree,
  type User,
  type WorkflowRun,
} from './schema.js';

const API_ORIGIN = 'https://api.github.com';
const PER_PAGE = 100;
const DEFAULT_MAX_PAGES = 10;

export type ClientOptions = RequestOptions & {
  guard?: RateLimitGuard;
};

export class GitHubClient {
  private readonly guard: RateLimitGuard;
  private readonly requestOptions: RequestOptions;

  constructor(options: ClientOptions = {}) {
    const { guard, ...requestOptions } = options;

    this.guard = guard ?? new RateLimitGuard();
    this.requestOptions = requestOptions;
  }

  async get(url: string): Promise<RequestResult> {
    if (new URL(url).origin !== API_ORIGIN) {
      throw new GitHubError(`Refusing to call a host other than ${API_ORIGIN}: ${url}`);
    }

    this.guard.check();

    try {
      const result = await request(url, this.requestOptions);

      this.guard.update(parseRateLimit(result.headers));

      return result;
    } catch (error) {
      if (error instanceof RateLimitError) {
        this.guard.update({ limit: 0, remaining: 0, resetAt: error.resetAt });
      }

      throw error;
    }
  }

  async getUser(login: string): Promise<User> {
    assertValidLogin(login);

    const { body } = await this.get(`${API_ORIGIN}/users/${login}`);
    const parsed = UserSchema.safeParse(body);

    if (!parsed.success) {
      throw new GitHubApiError(200, 'Unexpected shape of the user response');
    }

    return parsed.data;
  }

  async listRepos(login: string, maxPages = DEFAULT_MAX_PAGES): Promise<Repo[]> {
    assertValidLogin(login);

    const repos: Repo[] = [];
    let url: string | null = `${API_ORIGIN}/users/${login}/repos?per_page=${PER_PAGE}&sort=pushed`;

    for (let page = 0; url !== null && page < maxPages; page++) {
      const { body, headers } = await this.get(url);
      const parsed = ReposSchema.safeParse(body);

      if (!parsed.success) {
        throw new GitHubApiError(200, 'Unexpected shape of the repos response');
      }

      repos.push(...parsed.data);
      url = parseNextLink(headers.get('link'));
    }

    return repos;
  }

  async getTree(owner: string, repo: string, ref: string): Promise<Tree> {
    assertValidLogin(owner);
    assertValidRepoName(repo);

    const url = `${API_ORIGIN}/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`;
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
    const { body } = await this.get(`${API_ORIGIN}/repos/${owner}/${repo}/actions/runs?${query}`);
    const parsed = WorkflowRunsSchema.safeParse(body);

    if (!parsed.success) {
      throw new GitHubApiError(200, 'Unexpected shape of the workflow runs response');
    }

    return parsed.data.workflow_runs[0] ?? null;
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
