import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { RepoSchema, ReposSchema } from '../src/github/schema.js';

describe('ReposSchema', () => {
  it('accepts a valid list from the fixture', () => {
    const text = readFileSync('test/fixtures/repos.json', 'utf-8');
    const data: unknown = JSON.parse(text);

    const result = ReposSchema.safeParse(data);

    expect(result.success).toBe(true);
  });

  it('accepts a valid repo', () => {
    const result = RepoSchema.safeParse({
      name: 'x',
      full_name: 'gh',
      fork: false,
      archived: false,
      default_branch: 'main',
      pushed_at: '',
      description: '',
      topics: ['Html'],
      language: '',
      size: 2,
    });

    expect(result.success).toBe(true);
  });

  it('rejects a repo with a wrong field type', () => {
    const result = RepoSchema.safeParse({
      name: 21,
      full_name: 'gh',
      fork: false,
      archived: false,
      default_branch: 'main',
      pushed_at: '',
      description: '',
      topics: ['Html'],
      language: '',
      size: 2,
    });

    expect(result.success).toBe(false);
  });

  it('rejects a repo with missing fields', () => {
    const result = RepoSchema.safeParse({ name: 'x' });

    expect(result.success).toBe(false);
  });
});
