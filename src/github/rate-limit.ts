export type RateLimitInfo = { limit: number; remaining: number; resetAt: Date };

function parseCount(text: string): number | null {
  if (text.trim() === '') {
    return null;
  }

  const value = Number(text);

  if (!Number.isInteger(value) || value < 0) {
    return null;
  }

  return value;
}

export function parseRateLimit(headers: Headers): RateLimitInfo | null {
  const limitText = headers.get('x-ratelimit-limit');
  const remainingText = headers.get('x-ratelimit-remaining');
  const resetText = headers.get('x-ratelimit-reset');

  if (limitText === null || remainingText === null || resetText === null) {
    return null;
  }

  const limit = parseCount(limitText);
  const remaining = parseCount(remainingText);
  const reset = parseCount(resetText);

  if (limit === null || remaining === null || reset === null) {
    return null;
  }

  return { limit, remaining, resetAt: new Date(reset * 1000) };
}
