import { describe, it, expect } from 'vitest';
import {
  GitHubApiError,
  GitHubError,
  InvalidLoginError,
  NetworkError,
  NotFoundError,
  RateLimitError,
} from '../src/github/errors.js';

describe('GitHubError', () => {
  it('is an Error with its own name and message', () => {
    const error = new GitHubError('boom');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('GitHubError');
    expect(error.message).toBe('boom');
  });
});

describe('NotFoundError', () => {
  it('is a GitHubError and an Error', () => {
    const error = new NotFoundError('/users/ghost');

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toBeInstanceOf(GitHubError);
    expect(error).toBeInstanceOf(Error);
  });

  it('has its own name', () => {
    expect(new NotFoundError('/users/ghost').name).toBe('NotFoundError');
  });

  it('mentions the resource in the message', () => {
    expect(new NotFoundError('/users/ghost').message).toContain('/users/ghost');
  });

  it('keeps the resource in a field', () => {
    expect(new NotFoundError('/users/ghost').resource).toBe('/users/ghost');
  });
});

describe('RateLimitError', () => {
  const error = new RateLimitError(1796255315);

  expect(error).toBeInstanceOf(RateLimitError);
  expect(error).toBeInstanceOf(GitHubError);
  expect(error).toBeInstanceOf(Error);

  it('converts reset seconds to a Date in milliseconds', () => {
    const error = new RateLimitError(1796255315);

    expect(error.resetAt).toBeInstanceOf(Date);
    expect(error.resetAt.getTime()).toBe(1796255315000);
  });

  it('puts the reset time in ISO format into the message', () => {
    const error = new RateLimitError(1796255315);

    expect(error.message).toContain('2026-12-02T23:48:35.000Z');
  });
});

describe('GitHubApiError', () => {
  it('is a GitHubError and an Error', () => {
    const error = new GitHubApiError(500, 'Server Error');

    expect(error).toBeInstanceOf(GitHubApiError);
    expect(error).toBeInstanceOf(GitHubError);
    expect(error).toBeInstanceOf(Error);
  });

  it('has its own name', () => {
    expect(new GitHubApiError(500, 'Server Error').name).toBe('GitHubApiError');
  });

  it('puts both the text and the status into the message', () => {
    const error = new GitHubApiError(500, 'Server Error');

    expect(error.message).toContain('Server Error');
    expect(error.message).toContain('500');
  });

  it('keeps the status in a field', () => {
    expect(new GitHubApiError(500, 'Server Error').status).toBe(500);
  });
});

describe('catching errors by type', () => {
  it('lets the caller tell a rate limit from other errors', () => {
    expect(() => {
      throw new RateLimitError(1796255315);
    }).toThrow(RateLimitError);
  });
});

describe('NetworkError', () => {
  it('is a GitHubError with its own name', () => {
    const error = new NetworkError('https://api.github.com/users/octocat');

    expect(error).toBeInstanceOf(GitHubError);
    expect(error.name).toBe('NetworkError');
  });

  it('mentions the url and keeps the cause', () => {
    const cause = new TypeError('fetch failed');
    const error = new NetworkError('https://api.github.com/users/octocat', { cause });

    expect(error.message).toContain('https://api.github.com/users/octocat');
    expect(error.cause).toBe(cause);
  });
});

describe('InvalidLoginError', () => {
  it('is a GitHubError with its own name', () => {
    const error = new InvalidLoginError('../etc');

    expect(error).toBeInstanceOf(GitHubError);
    expect(error.name).toBe('InvalidLoginError');
  });

  it('keeps the login and shows it quoted in the message', () => {
    const error = new InvalidLoginError('a b');

    expect(error.login).toBe('a b');
    expect(error.message).toContain('"a b"');
  });
});
