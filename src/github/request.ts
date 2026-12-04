import { cacheKey, type HttpCache } from './cache.js';
import {
  GitHubApiError,
  GitHubError,
  NetworkError,
  NotFoundError,
  RateLimitError,
} from './errors.js';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 500;
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = [301, 302, 307, 308];

export type RequestOptions = {
  token?: string;
  fetchFn?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  retries?: number;
  cache?: HttpCache;
  sleep?: (ms: number) => Promise<void>;
  // Redirects are followed only inside this origin. Defaults to the origin of the request.
  allowedOrigin?: string;
};

export type RequestResult = {
  body: unknown;
  headers: Headers;
  fromCache: boolean;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(error: unknown): boolean {
  if (error instanceof NetworkError) {
    return true;
  }

  return error instanceof GitHubApiError && error.status >= 500;
}

export async function request(url: string, options: RequestOptions = {}): Promise<RequestResult> {
  const maxRetries = options.retries ?? DEFAULT_RETRIES;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 0; ; attempt++) {
    try {
      return await requestOnce(url, options);
    } catch (error) {
      if (attempt >= maxRetries || !isRetryable(error)) {
        throw error;
      }

      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
    }
  }
}

async function requestOnce(url: string, options: RequestOptions): Promise<RequestResult> {
  const fetchFn = options.fetchFn ?? fetch;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'repo-health',
  };

  if (options.token !== undefined) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const key = cacheKey(url);
  const cached = await options.cache?.get(key);

  if (cached !== undefined) {
    headers['If-None-Match'] = cached.etag;
  }

  const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let response: Response;

  const allowedOrigin = options.allowedOrigin ?? new URL(url).origin;
  let target = url;

  // Redirects are followed by hand, so that the token is never sent to another host.
  for (let hop = 0; ; hop++) {
    try {
      response = await fetchFn(target, { headers, signal, redirect: 'manual' });
    } catch (cause) {
      throw new NetworkError(target, { cause });
    }

    if (!REDIRECT_STATUSES.includes(response.status)) {
      break;
    }

    const location = response.headers.get('location');

    if (location === null || hop >= MAX_REDIRECTS) {
      throw new GitHubApiError(response.status, 'GitHub sent a redirect that cannot be followed');
    }

    target = new URL(location, target).toString();

    if (new URL(target).origin !== allowedOrigin) {
      throw new GitHubError(`Refusing to follow a redirect to another host: ${target}`);
    }
  }

  if (response.status === 304) {
    if (cached === undefined) {
      throw new GitHubApiError(304, 'GitHub answered 304 to a request without an ETag');
    }

    return { body: cached.body, headers: response.headers, fromCache: true };
  }

  if (!response.ok) {
    await throwForStatus(url, response, options.now ?? Date.now, options.token);
  }

  let body: unknown;

  try {
    body = await response.json();
  } catch {
    throw new GitHubApiError(response.status, 'GitHub returned a body that is not JSON');
  }

  const etag = response.headers.get('etag');

  if (options.cache !== undefined && etag !== null) {
    await options.cache.set(key, { etag, body });
  }

  return { body, headers: response.headers, fromCache: false };
}

function rateLimitResetSeconds(response: Response, now: () => number): number | null {
  const retryAfter = Number(response.headers.get('retry-after'));

  if (response.headers.has('retry-after') && Number.isInteger(retryAfter) && retryAfter >= 0) {
    return Math.floor(now() / 1000) + retryAfter;
  }

  const reset = Number(response.headers.get('x-ratelimit-reset'));

  if (response.headers.get('x-ratelimit-remaining') === '0' && Number.isInteger(reset)) {
    return reset;
  }

  return null;
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();

    if (typeof body === 'object' && body !== null && 'message' in body) {
      const message = body.message;

      if (typeof message === 'string') {
        return message;
      }
    }
  } catch {
    // the body is not JSON, fall through to the default message
  }

  return 'GitHub request failed';
}

// GitHub does not echo tokens, but an error message ends up in logs and exceptions, so it is
// cleaned anyway.
function withoutToken(message: string, token: string | undefined): string {
  return token === undefined || token === '' ? message : message.replaceAll(token, '[redacted]');
}

async function throwForStatus(
  url: string,
  response: Response,
  now: () => number,
  token: string | undefined,
): Promise<never> {
  if (response.status === 403 || response.status === 429) {
    const resetSeconds = rateLimitResetSeconds(response, now);

    if (resetSeconds !== null) {
      throw new RateLimitError(resetSeconds);
    }
  }

  if (response.status === 404) {
    throw new NotFoundError(new URL(url).pathname);
  }

  throw new GitHubApiError(response.status, withoutToken(await errorMessage(response), token));
}
