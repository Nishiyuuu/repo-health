// 1: header = null
// 2: header = ''

// 3: all four relations (from the GitHub docs), expect page=4
const FULL =
  '<https://api.github.com/repositories/1300192/issues?page=2>; rel="prev", ' +
  '<https://api.github.com/repositories/1300192/issues?page=4>; rel="next", ' +
  '<https://api.github.com/repositories/1300192/issues?page=515>; rel="last", ' +
  '<https://api.github.com/repositories/1300192/issues?page=1>; rel="first"';

// 4: last page, no "next", expect null
const LAST_PAGE =
  '<https://api.github.com/repositories/1300192/issues?page=514>; rel="prev", ' +
  '<https://api.github.com/repositories/1300192/issues?page=1>; rel="first"';

// 5: "last" comes before "next", expect page=2
const REVERSED =
  '<https://api.github.com/user/583231/repos?page=5>; rel="last", ' +
  '<https://api.github.com/user/583231/repos?page=2>; rel="next"';

// 6: no space after the semicolon, expect page=2
const NO_SPACE = '<https://api.github.com/user/583231/repos?page=2>;rel="next"';

// 7: garbage, expect null
const GARBAGE = 'hello world';

// 8: another host, expect null
const OTHER_HOST = '<https://evil.example/repos?page=2>; rel="next"';

// 9: http instead of https, expect null
const PLAIN_HTTP = '<http://api.github.com/user/583231/repos?page=2>; rel="next"';

// 10: not a url at all, expect null (and no crash)
const NOT_A_URL = '<not a url>; rel="next"';

import { describe, it, expect } from 'vitest';
import { parseNextLink } from '../src/github/link.js';

describe('parseNextLink', () => {
  it.each([
    { name: 'null header', header: null, expected: null },
    { name: 'empty header', header: '', expected: null },
    {
      name: 'all four relations',
      header: FULL,
      expected: 'https://api.github.com/repositories/1300192/issues?page=4',
    },
    {
      name: 'last page without next',
      header: LAST_PAGE,
      expected: null,
    },
    {
      name: 'next after last',
      header: REVERSED,
      expected: 'https://api.github.com/user/583231/repos?page=2',
    },
    {
      name: 'no space after semicolon',
      header: NO_SPACE,
      expected: 'https://api.github.com/user/583231/repos?page=2',
    },
    {
      name: 'garbage text',
      header: GARBAGE,
      expected: null,
    },
    {
      name: 'another host',
      header: OTHER_HOST,
      expected: null,
    },
    {
      name: 'plain http',
      header: PLAIN_HTTP,
      expected: null,
    },
    {
      name: 'not a url',
      header: NOT_A_URL,
      expected: null,
    },
  ])('returns the right result for $name', ({ header, expected }) => {
    expect(parseNextLink(header)).toBe(expected);
  });
});
