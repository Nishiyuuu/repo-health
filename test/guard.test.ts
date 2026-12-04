import { describe, it, expect } from 'vitest';
import { RateLimitError } from '../src/github/errors.js';
import { RateLimitGuard } from '../src/github/guard.js';

const RESET_AT = new Date('2026-12-04T12:00:00Z');
const BEFORE_RESET = RESET_AT.getTime() - 60_000;
const AFTER_RESET = RESET_AT.getTime() + 1_000;

describe('RateLimitGuard', () => {
  it('lets requests through before it knows anything', () => {
    const guard = new RateLimitGuard();

    expect(() => guard.check()).not.toThrow();
  });

  it('lets requests through while enough budget is left', () => {
    const guard = new RateLimitGuard({ threshold: 50, now: () => BEFORE_RESET });

    guard.update({ limit: 5000, remaining: 50, resetAt: RESET_AT });

    expect(() => guard.check()).not.toThrow();
  });

  it('blocks requests when the budget drops below the threshold', () => {
    const guard = new RateLimitGuard({ threshold: 50, now: () => BEFORE_RESET });

    guard.update({ limit: 5000, remaining: 49, resetAt: RESET_AT });

    expect(() => guard.check()).toThrow(RateLimitError);
  });

  it('reports when the window resets', () => {
    const guard = new RateLimitGuard({ now: () => BEFORE_RESET });

    guard.update({ limit: 5000, remaining: 0, resetAt: RESET_AT });

    expect(() => guard.check()).toThrowError(expect.objectContaining({ resetAt: RESET_AT }));
  });

  it('lets requests through again after the reset time', () => {
    let now = BEFORE_RESET;
    const guard = new RateLimitGuard({ now: () => now });
    guard.update({ limit: 5000, remaining: 0, resetAt: RESET_AT });

    expect(() => guard.check()).toThrow(RateLimitError);

    now = AFTER_RESET;

    expect(() => guard.check()).not.toThrow();
  });

  it('keeps the previous numbers when a response has no rate limit headers', () => {
    const guard = new RateLimitGuard({ now: () => BEFORE_RESET });
    guard.update({ limit: 5000, remaining: 0, resetAt: RESET_AT });

    guard.update(null);

    expect(() => guard.check()).toThrow(RateLimitError);
  });

  it('uses the newest numbers', () => {
    const guard = new RateLimitGuard({ now: () => BEFORE_RESET });
    guard.update({ limit: 5000, remaining: 0, resetAt: RESET_AT });

    guard.update({ limit: 5000, remaining: 4000, resetAt: RESET_AT });

    expect(() => guard.check()).not.toThrow();
  });

  it('reports every reading and ignores a response without limit headers', () => {
    const seen: number[] = [];
    const guard = new RateLimitGuard({ onUpdate: (info) => seen.push(info.remaining) });

    guard.update({ limit: 5000, remaining: 4000, resetAt: RESET_AT });
    guard.update(null);
    guard.update({ limit: 5000, remaining: 3999, resetAt: RESET_AT });

    expect(seen).toEqual([4000, 3999]);
  });
});
