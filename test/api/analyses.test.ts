import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RateLimitError } from '../../src/github/errors.js';
import { createTestDb, databaseUrl, type TestDb } from '../helpers/db.js';
import { makeApp, seedAnalysis, type FakeGitHub } from './helpers.js';

const UUID = '00000000-0000-4000-8000-000000000000';

describe.skipIf(databaseUrl === undefined)('POST /api/analyses', () => {
  let testDb: TestDb;
  let app: FastifyInstance;
  let github: FakeGitHub;

  beforeAll(async () => {
    testDb = await createTestDb();
    ({ app, github } = await makeApp(testDb.db, { analysesPerHour: 1000 }));
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  const post = (payload: unknown) =>
    app.inject({ method: 'POST', url: '/api/analyses', payload: payload as object });

  it.each(['../etc/passwd', 'a b', '-', 'x'.repeat(40), 'name?x=1', 'a/b'])(
    'rejects the login %j before any GitHub request',
    async (login) => {
      const before = github.lookups.length;

      const response = await post({ login });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('INVALID_LOGIN');
      expect(github.lookups.length).toBe(before);
    },
  );

  it.each([{}, { login: 42 }, { login: '' }, { login: 'octocat', includeForks: 'yes' }])(
    'rejects the body %j as invalid',
    async (payload) => {
      const response = await post(payload);

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    },
  );

  it('answers 404 USER_NOT_FOUND for a login that does not exist', async () => {
    const response = await post({ login: 'ghost-user' });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('USER_NOT_FOUND');
  });

  it('queues a new analysis and a list_repos job', async () => {
    const response = await post({ login: 'octocat' });

    expect(response.statusCode).toBe(202);
    const body = response.json();
    expect(body).toMatchObject({ login: 'octocat', status: 'queued', reuse: 'none' });

    const jobs = await testDb.db.query<{ kind: string }>(
      'SELECT kind FROM jobs WHERE analysis_id = $1',
      [body.id],
    );
    expect(jobs.rows.map((row) => row.kind)).toEqual(['list_repos']);
  });

  it('returns the running analysis instead of starting another', async () => {
    const first = (await post({ login: 'OctoCat' })).json();
    const second = (await post({ login: 'octocat' })).json();

    expect(second.id).toBe(first.id);
    expect(second.reuse).toBe('active');
  });

  it('does not ask GitHub again about an account it already knows', async () => {
    await post({ login: 'octocat' });
    const before = github.lookups.length;

    await post({ login: 'octocat' });

    expect(github.lookups.length).toBe(before);
  });

  it('creates only one analysis when many requests arrive together', async () => {
    const responses = await Promise.all(Array.from({ length: 6 }, () => post({ login: 'racer' })));
    // racer is unknown to the fake GitHub, so add it and try again
    expect(responses.every((r) => r.statusCode === 404)).toBe(true);

    github.known['racer'] = 777;
    const together = await Promise.all(Array.from({ length: 6 }, () => post({ login: 'racer' })));
    const ids = new Set(together.map((response) => response.json().id));

    expect(ids.size).toBe(1);
  });

  it('answers 503 with a retry time when the GitHub limit is used up', async () => {
    github.fail = new RateLimitError(4_102_444_800);

    const response = await post({ login: 'limited' });

    github.fail = null;
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe('GITHUB_UNAVAILABLE');
    expect(response.json().error.details.retryAt).toBe('2100-01-01T00:00:00.000Z');
  });

  it('does not leak GitHub details when GitHub fails', async () => {
    github.fail = new Error('socket hang up at 10.0.0.5 with token ghp_secret');

    const response = await post({ login: 'broken' });

    github.fail = null;
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('ghp_secret');
    expect(response.body).not.toContain('10.0.0.5');
  });
});

describe.skipIf(databaseUrl === undefined)('cache, refresh and limits', () => {
  let testDb: TestDb;
  let app: FastifyInstance;

  beforeAll(async () => {
    testDb = await createTestDb();
    ({ app } = await makeApp(testDb.db, { analysesPerHour: 1000 }));
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  const post = (payload: unknown) =>
    app.inject({ method: 'POST', url: '/api/analyses', payload: payload as object });

  it('returns a fresh finished analysis from the cache', async () => {
    const { analysisId } = await seedAnalysis(testDb.db, 'octocat', [{ fullName: 'octocat/a' }]);

    const response = await post({ login: 'octocat' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: analysisId, reuse: 'cached', status: 'done' });
  });

  it('starts a new analysis when the cached one is older than the TTL', async () => {
    await testDb.db.query(`UPDATE analyses SET finished_at = now() - interval '7 hours'`);

    const response = await post({ login: 'octocat' });

    expect(response.statusCode).toBe(202);
    expect(response.json().reuse).toBe('none');
  });

  it('does not reuse a cached analysis made with other options', async () => {
    await testDb.db.query(`UPDATE analyses SET status = 'done', finished_at = now()`);

    const response = await post({ login: 'octocat', includeForks: true });

    expect(response.statusCode).toBe(202);
    expect(response.json().reuse).toBe('none');
  });

  it('refuses a refresh right after an analysis', async () => {
    await testDb.db.query(`UPDATE analyses SET status = 'done', finished_at = now()`);

    const response = await post({ login: 'octocat', refresh: true });

    expect(response.statusCode).toBe(429);
    expect(response.json().error.code).toBe('TOO_MANY_REQUESTS');
    expect(response.json().error.details.retryAt).toBeTypeOf('string');
  });

  it('allows a refresh after the cooldown', async () => {
    await testDb.db.query(
      `UPDATE analyses SET status = 'done', created_at = now() - interval '11 minutes'`,
    );

    const response = await post({ login: 'octocat', refresh: true });

    expect(response.statusCode).toBe(202);
  });
});

describe.skipIf(databaseUrl === undefined)('limit per address', () => {
  let testDb: TestDb;
  let app: FastifyInstance;

  beforeAll(async () => {
    testDb = await createTestDb();
    ({ app } = await makeApp(testDb.db, { analysesPerHour: 3 }));
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  it('stops one address after its hourly share', async () => {
    const statuses: number[] = [];

    for (let i = 0; i < 5; i++) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/analyses',
        payload: { login: 'octocat' },
      });
      statuses.push(response.statusCode);

      if (response.statusCode === 429) {
        expect(response.json().error.code).toBe('TOO_MANY_REQUESTS');
      }
    }

    expect(statuses.slice(0, 3)).toEqual([202, 202, 202]);
    expect(statuses.slice(3)).toEqual([429, 429]);
  });

  it('counts addresses separately', async () => {
    const other = await app.inject({
      method: 'POST',
      url: '/api/analyses',
      payload: { login: 'octocat' },
      remoteAddress: '203.0.113.9',
    });

    expect(other.statusCode).toBe(202);
  });
});

describe.skipIf(databaseUrl === undefined)('reading an analysis', () => {
  let testDb: TestDb;
  let app: FastifyInstance;
  let analysisId: string;
  let snapshotIds: Record<string, number>;

  beforeAll(async () => {
    testDb = await createTestDb();
    ({ app } = await makeApp(testDb.db));
    ({ analysisId, snapshotIds } = await seedAnalysis(testDb.db, 'reader', [
      {
        fullName: 'reader/strong',
        paths: ['README.md', 'LICENSE', '.gitignore'],
        codeFileCount: 20,
      },
      { fullName: 'reader/weak', paths: [], codeFileCount: 1 },
      { fullName: 'reader/forked', skippedReason: 'fork' },
    ]));
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  const get = (url: string) => app.inject({ method: 'GET', url });

  it.each(['/api/analyses/not-a-uuid', `/api/analyses/${UUID}`, `/api/analyses/${UUID}/repos`])(
    'answers 404 for %s',
    async (url) => {
      const response = await get(url);

      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe('NOT_FOUND');
    },
  );

  it('returns the summary with categories and fixes', async () => {
    const response = await get(`/api/analyses/${analysisId}`);
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body).toMatchObject({
      id: analysisId,
      login: 'reader',
      status: 'done',
      profileScore: 55.5,
      stale: false,
      reposTotal: 3,
      reposAnalyzed: 2,
      skipped: { fork: 1 },
    });
    expect(body.categories.map((entry: { category: string }) => entry.category)).toEqual([
      'documentation',
      'ci',
      'tests',
      'activity',
      'hygiene',
    ]);
    expect(body.fixes.length).toBeGreaterThan(0);
    expect(body.fixes[0]).toHaveProperty('advice');
    expect(body.progress).toEqual({ finished: 2, planned: 2 });
  });

  it('marks results of an older ruleset as stale', async () => {
    const { analysisId: oldId } = await seedAnalysis(testDb.db, 'olduser', [
      { fullName: 'olduser/a' },
    ]);
    await testDb.db.query(`UPDATE analyses SET ruleset_version = 'v0' WHERE id = $1`, [oldId]);

    expect((await get(`/api/analyses/${oldId}`)).json().stale).toBe(true);
  });

  it('does not show categories while the analysis is running', async () => {
    const { analysisId: runningId } = await seedAnalysis(
      testDb.db,
      'busy',
      [{ fullName: 'busy/a' }],
      {
        done: false,
      },
    );

    const body = (await get(`/api/analyses/${runningId}`)).json();

    expect(body.status).toBe('queued');
    expect(body.categories).toEqual([]);
    expect(body.fixes).toEqual([]);
  });

  it('lists repositories, best score first by default', async () => {
    const body = (await get(`/api/analyses/${analysisId}/repos`)).json();

    expect(body.repos.map((repo: { fullName: string }) => repo.fullName)).toEqual([
      'reader/strong',
      'reader/weak',
      'reader/forked',
    ]);
  });

  it('sorts by name in both directions', async () => {
    const asc = (await get(`/api/analyses/${analysisId}/repos?sort=name&order=asc`)).json();
    const desc = (await get(`/api/analyses/${analysisId}/repos?sort=name&order=desc`)).json();

    expect(asc.repos[0].fullName).toBe('reader/forked');
    expect(desc.repos[0].fullName).toBe('reader/weak');
  });

  it('filters by what was analysed and by a search text', async () => {
    const skipped = (await get(`/api/analyses/${analysisId}/repos?show=skipped`)).json();
    const analysed = (await get(`/api/analyses/${analysisId}/repos?show=analyzed&q=STRONG`)).json();

    expect(skipped.repos.map((repo: { skippedReason: string }) => repo.skippedReason)).toEqual([
      'fork',
    ]);
    expect(analysed.repos.map((repo: { fullName: string }) => repo.fullName)).toEqual([
      'reader/strong',
    ]);
  });

  it('rejects an unknown sort field', async () => {
    const response = await get(`/api/analyses/${analysisId}/repos?sort=password`);

    expect(response.statusCode).toBe(400);
  });

  it('returns every rule with evidence and advice for one repository', async () => {
    const id = snapshotIds['reader/weak'];
    const response = await get(`/api/analyses/${analysisId}/repos/${id}`);
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.fullName).toBe('reader/weak');
    expect(body.rules).toHaveLength(15);
    const readme = body.rules.find((rule: { ruleId: string }) => rule.ruleId === 'DOC-1');
    expect(readme).toMatchObject({ title: 'README exists', category: 'documentation', points: 0 });
    expect(readme.evidence).not.toBe('');
    expect(readme.advice).not.toBeNull();
  });

  it('does not show a repository of another analysis', async () => {
    const { snapshotIds: other } = await seedAnalysis(testDb.db, 'other', [
      { fullName: 'other/x' },
    ]);

    const response = await get(`/api/analyses/${analysisId}/repos/${other['other/x']}`);

    expect(response.statusCode).toBe(404);
  });
});

describe.skipIf(databaseUrl === undefined)('progress events', () => {
  let testDb: TestDb;
  let app: FastifyInstance;

  beforeAll(async () => {
    testDb = await createTestDb();
    ({ app } = await makeApp(testDb.db, { eventIntervalMs: 20 }));
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  it('sends the final state of a finished analysis and closes', async () => {
    const { analysisId } = await seedAnalysis(testDb.db, 'events-done', [
      { fullName: 'events-done/a' },
    ]);

    const response = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/events` });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.body).toContain('event: progress');
    expect(response.body).toContain('"status":"done"');
  });

  it('answers 404 as a normal error before the stream starts', async () => {
    const response = await app.inject({ method: 'GET', url: `/api/analyses/${UUID}/events` });

    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).toContain('application/json');
  });

  it('streams changes while the analysis runs', async () => {
    const { analysisId } = await seedAnalysis(
      testDb.db,
      'events-live',
      [{ fullName: 'events-live/a' }],
      {
        done: false,
      },
    );
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;

    const response = await fetch(`http://127.0.0.1:${port}/api/analyses/${analysisId}/events`);
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let text = '';

    setTimeout(() => {
      void testDb.db.query(`UPDATE analyses SET status = 'running' WHERE id = $1`, [analysisId]);
    }, 100);
    setTimeout(() => {
      void testDb.db.query(
        `UPDATE analyses SET status = 'done', finished_at = now() WHERE id = $1`,
        [analysisId],
      );
    }, 250);

    while (reader !== undefined) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      text += decoder.decode(value);
    }

    expect(text).toContain('"status":"queued"');
    expect(text).toContain('"status":"running"');
    expect(text).toContain('"status":"done"');
    expect(text.indexOf('"status":"running"')).toBeLessThan(text.indexOf('"status":"done"'));
  });
});
