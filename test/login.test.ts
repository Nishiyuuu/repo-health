import { describe, it, expect } from 'vitest';
import { isValidLogin } from '../src/login.js';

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
