import { describe, expect, it } from 'vitest';
import { createLogger, redact } from '../src/log.js';

describe('createLogger', () => {
  it('writes one JSON object per line', () => {
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line));

    log('info', 'job done', { jobId: 7 });

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? '{}');
    expect(entry).toMatchObject({ level: 'info', msg: 'job done', jobId: 7 });
    expect(new Date(entry.time).getTime()).not.toBeNaN();
  });

  it('never writes a secret field', () => {
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line));

    log('error', 'call failed', {
      githubToken: 'ghp_abc',
      authorization: 'Bearer abc',
      status: 500,
    });

    expect(lines[0]).not.toContain('ghp_abc');
    expect(lines[0]).not.toContain('Bearer abc');
    expect(JSON.parse(lines[0] ?? '{}').status).toBe(500);
  });
});

describe('redact', () => {
  it.each(['token', 'GITHUB_TOKEN', 'apiSecret', 'password', 'Authorization', 'cookie'])(
    'hides %s',
    (key) => {
      expect(redact({ [key]: 'value' })).toEqual({ [key]: '[redacted]' });
    },
  );

  it('keeps ordinary fields', () => {
    expect(redact({ jobId: 1, kind: 'finalize' })).toEqual({ jobId: 1, kind: 'finalize' });
  });
});
