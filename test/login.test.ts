import { describe, it, expect } from 'vitest';
import { isValidLogin, isValidRepoName } from '../src/login.js';

describe('isValidLogin', () => {
  it.each([
    'a',
    'octocat',
    'OctoCat',
    'Nishiyuuu',
    'user-name',
    '123',
    '1abc',
    'old-user-',
    'a--b',
    'a'.repeat(39),
  ])('accepts %s', (value) => {
    expect(isValidLogin(value)).toBe(true);
  });

  it.each([
    '',
    '-start',
    'has space',
    ' octocat',
    'user.name',
    'user_name',
    'a/b',
    '../etc',
    'octocat\n',
    'łukasz',
    'a'.repeat(40),
  ])('rejects %s', (value) => {
    expect(isValidLogin(value)).toBe(false);
  });
});

describe('isValidRepoName', () => {
  it.each(['repo-health', 'my_repo', 'v1.2', '.github', 'a'.repeat(100)])('accepts %s', (value) => {
    expect(isValidRepoName(value)).toBe(true);
  });

  it.each(['', '.', '..', 'a/b', 'a b', '../x', 'a?b', 'a#b', 'a'.repeat(101)])(
    'rejects %j',
    (value) => {
      expect(isValidRepoName(value)).toBe(false);
    },
  );
});
