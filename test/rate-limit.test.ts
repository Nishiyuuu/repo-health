import { describe, it, expect } from 'vitest';
import { parseRateLimit } from '../src/github/rate-limit.js';

function validHeaders(): Headers {
  return new Headers({
    'x-ratelimit-limit': '5000',
    'x-ratelimit-remaining': '4990',
    'x-ratelimit-reset': '1796255315',
  });
}

describe('parseRateLimit', () => {
  it('parses valid headers', () => {
    expect(parseRateLimit(validHeaders())).toEqual({
      limit: 5000,
      remaining: 4990,
      resetAt: new Date('2026-12-02T23:48:35.000Z'),
    });
  });

  it('accepts zero remaining requests', () => {
    const headers = validHeaders();
    headers.set('x-ratelimit-remaining', '0');

    expect(parseRateLimit(headers)?.remaining).toBe(0);
  });

  it.each(['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'])(
    'returns null when %s is missing',
    (name) => {
      const headers = validHeaders();
      headers.delete(name);

      expect(parseRateLimit(headers)).toBeNull();
    },
  );

  it.each([
    { name: 'not a number', value: 'abc' },
    { name: 'a decimal', value: '12.5' },
    { name: 'negative', value: '-1' },
    { name: 'empty', value: '' },
  ])('returns null when remaining is $name', ({ value }) => {
    const headers = validHeaders();
    headers.set('x-ratelimit-remaining', value);

    expect(parseRateLimit(headers)).toBeNull();
  });

  it('returns null when reset is empty', () => {
    const headers = validHeaders();
    headers.set('x-ratelimit-reset', '');

    expect(parseRateLimit(headers)).toBeNull();
  });
});
