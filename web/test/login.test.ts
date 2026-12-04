import { describe, expect, it } from 'vitest';
import { isPlausibleLogin, normalizeLogin } from '../src/login.js';

describe('normalizeLogin', () => {
  it.each([
    ['octocat', 'octocat'],
    ['  octocat  ', 'octocat'],
    ['@octocat', 'octocat'],
    ['https://github.com/octocat', 'octocat'],
    ['github.com/octocat/hello-world', 'octocat'],
    ['https://www.github.com/octocat?tab=repositories', 'octocat'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeLogin(input)).toBe(expected);
  });
});

describe('isPlausibleLogin', () => {
  it.each(['octocat', 'a', 'a-b-c', 'A1', 'x'.repeat(39)])('accepts %s', (login) => {
    expect(isPlausibleLogin(login)).toBe(true);
  });

  it.each(['', '-a', 'a-', 'a--b', 'a b', 'a_b', 'x'.repeat(40), 'octo/cat'])(
    'rejects %j',
    (login) => {
      expect(isPlausibleLogin(login)).toBe(false);
    },
  );
});
