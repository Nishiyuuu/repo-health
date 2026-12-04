import { describe, expect, it } from 'vitest';
import { Metrics } from '../src/metrics.js';

describe('Metrics', () => {
  it('counts', () => {
    const metrics = new Metrics();

    metrics.increment('github_requests_total');
    metrics.increment('github_requests_total', {}, 2);

    expect(metrics.value('github_requests_total')).toBe(3);
  });

  it('keeps separate counts for separate labels', () => {
    const metrics = new Metrics();

    metrics.increment('github_requests_total', { status: '200' });
    metrics.increment('github_requests_total', { status: '404' });
    metrics.increment('github_requests_total', { status: '200' });

    expect(metrics.value('github_requests_total', { status: '200' })).toBe(2);
    expect(metrics.value('github_requests_total', { status: '404' })).toBe(1);
  });

  it('sets a gauge to the latest value', () => {
    const metrics = new Metrics();

    metrics.set('github_rate_limit_remaining', 4000);
    metrics.set('github_rate_limit_remaining', 3990);

    expect(metrics.value('github_rate_limit_remaining')).toBe(3990);
  });

  it('prints the Prometheus text format', () => {
    const metrics = new Metrics();
    metrics.describe('github_requests_total', 'Requests sent to GitHub');
    metrics.increment('github_requests_total', { status: '200' });
    metrics.set('github_rate_limit_remaining', 4999);

    expect(metrics.render()).toBe(
      [
        '# HELP github_requests_total Requests sent to GitHub',
        '# TYPE github_requests_total counter',
        'github_requests_total{status="200"} 1',
        '# TYPE github_rate_limit_remaining gauge',
        'github_rate_limit_remaining 4999',
        '',
      ].join('\n'),
    );
  });

  it('escapes quotes in label values', () => {
    const metrics = new Metrics();

    metrics.increment('x', { kind: 'a"b' });

    expect(metrics.render()).toContain('x{kind="a\\"b"} 1');
  });

  it('returns undefined for something never recorded', () => {
    expect(new Metrics().value('nothing')).toBeUndefined();
  });
});
