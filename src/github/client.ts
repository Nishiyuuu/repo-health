import { RateLimitError, GitHubError } from './errors.js';
import { RateLimitGuard } from './guard.js';
import { parseRateLimit } from './rate-limit.js';
import { request, type RequestOptions, type RequestResult } from './request.js';

const API_ORIGIN = 'https://api.github.com';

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
}
