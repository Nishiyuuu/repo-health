import { describe, expect, it } from 'vitest';
import {
  DeletionChallengeSchema,
  DeletionResultSchema,
  HistorySchema,
  MethodologySchema,
  ProgressEventSchema,
  RepoDetailSchema,
  ReposSchema,
  StartSchema,
  SummarySchema,
} from '../src/api.js';
import { createBackend } from '../demo/backend.js';

// The live demo answers with a stand-in for the server. These tests make sure its answers are
// the ones the pages expect, because the pages check every answer with the same schemas.

function setup() {
  let now = Date.parse('2026-12-15T12:00:00Z');
  const backend = createBackend(() => now);
  const wait = (ms: number) => {
    now += ms;
  };

  function finished(login = 'octocat', includeForks = false) {
    const started = StartSchema.parse(
      backend.handle('POST', '/api/analyses', { login, includeForks }).body,
    );
    wait(20_000);
    return started.id;
  }

  return { backend, wait, finished };
}

describe('demo backend', () => {
  it('starts an analysis and reports progress until it is done', () => {
    const { backend, wait } = setup();
    const reply = backend.handle('POST', '/api/analyses', { login: 'octocat' });
    const started = StartSchema.parse(reply.body);

    expect(reply.status).toBe(202);
    expect(started.status).toBe('queued');

    wait(2_000);
    const running = ProgressEventSchema.parse(backend.progressOf(started.id));
    expect(running.status).toBe('running');
    expect(running.progress.finished).toBeGreaterThan(0);
    expect(running.progress.finished).toBeLessThan(running.progress.planned ?? 0);

    wait(20_000);
    const done = ProgressEventSchema.parse(backend.progressOf(started.id));
    expect(done.status).toBe('done');
    expect(done.profileScore).not.toBeNull();
  });

  it('gives a summary that follows the real schema, scored by the real rules', () => {
    const { backend, finished } = setup();
    const summary = SummarySchema.parse(backend.handle('GET', `/api/analyses/${finished()}`).body);

    expect(summary.status).toBe('done');
    expect(summary.login).toBe('octocat');
    expect(summary.profileScore).toBeGreaterThan(0);
    expect(summary.profileScore).toBeLessThan(100);
    expect(summary.categories).toHaveLength(5);
    expect(summary.fixes.length).toBeGreaterThan(0);
    expect(summary.skipped).toEqual({ fork: 1, archived: 1, empty: 1 });
  });

  it('counts forks only when they are included', () => {
    const { backend, finished } = setup();
    const without = SummarySchema.parse(
      backend.handle('GET', `/api/analyses/${finished('a')}`).body,
    );
    const withForks = SummarySchema.parse(
      backend.handle('GET', `/api/analyses/${finished('b', true)}`).body,
    );

    expect(withForks.reposAnalyzed).toBe((without.reposAnalyzed ?? 0) + 1);
    expect(withForks.skipped.fork).toBeUndefined();
  });

  it('lists repositories and explains every rule of one of them', () => {
    const { backend, finished } = setup();
    const id = finished();
    const { repos } = ReposSchema.parse(
      backend.handle('GET', `/api/analyses/${id}/repos?show=all&sort=score&order=desc`).body,
    );
    const best = repos[0];

    expect(repos).toHaveLength(10);
    expect(best?.score).toBeGreaterThanOrEqual(
      repos.find((repo) => repo.score !== null && repo !== best)?.score ?? 0,
    );

    const detail = RepoDetailSchema.parse(
      backend.handle('GET', `/api/analyses/${id}/repos/${best?.id}`).body,
    );
    expect(detail.rules.length).toBeGreaterThan(10);
    expect(detail.rules.every((rule) => rule.evidence !== '')).toBe(true);
  });

  it('keeps an earlier analysis in the history', () => {
    const { backend, finished } = setup();
    finished();
    const history = HistorySchema.parse(
      backend.handle('GET', '/api/accounts/octocat/history').body,
    );

    expect(history.entries).toHaveLength(2);
    expect(history.entries[0]?.finishedAt).not.toBeNull();
    expect(Date.parse(history.entries[0]?.finishedAt ?? '')).toBeGreaterThan(
      Date.parse(history.entries[1]?.finishedAt ?? ''),
    );
  });

  it('serves the real method description', () => {
    const { backend } = setup();
    const method = MethodologySchema.parse(backend.handle('GET', '/api/methodology').body);

    expect(method.rules.length).toBeGreaterThan(10);
  });

  it('deletes the data after the two deletion steps', () => {
    const { backend, finished } = setup();
    finished();
    const challenge = DeletionChallengeSchema.parse(
      backend.handle('POST', '/api/accounts/octocat/deletion').body,
    );
    const wrong = backend.handle('DELETE', '/api/accounts/octocat', { token: 'nope' });
    const result = DeletionResultSchema.parse(
      backend.handle('DELETE', '/api/accounts/octocat', { token: challenge.token }).body,
    );

    expect(wrong.status).toBe(403);
    expect(result.analyses).toBe(2);
    expect(backend.handle('GET', '/api/accounts/octocat/history').status).toBe(404);
  });

  it('answers 404 for things that do not exist', () => {
    const { backend } = setup();

    expect(backend.handle('GET', '/api/analyses/missing').status).toBe(404);
    expect(backend.handle('GET', '/api/nothing').status).toBe(404);
  });
});
