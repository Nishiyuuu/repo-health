import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setAnalysisStatus } from '../../src/db/analyses.js';
import { RateLimitError } from '../../src/github/errors.js';
import { createTestDb, databaseUrl, type TestDb } from '../helpers/db.js';
import { makeApp, seedAnalysis, type FakeGitHub } from './helpers.js';

const NOW = new Date('2026-12-04T12:00:00Z');

describe.skipIf(databaseUrl === undefined)('deleting the data of an account', () => {
  let testDb: TestDb;
  let app: FastifyInstance;
  let github: FakeGitHub;
  let clock: Date;

  beforeAll(async () => {
    testDb = await createTestDb();
    const made = await makeApp(testDb.db, { now: () => clock, analysesPerHour: 1000 });

    app = made.app;
    github = made.github;
  });

  beforeEach(() => {
    clock = NOW;
    github.existingRepos.clear();
    github.repoChecks.length = 0;
    github.fail = null;
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  async function challenge(login: string) {
    const response = await app.inject({ method: 'POST', url: `/api/accounts/${login}/deletion` });

    return { response, body: response.json() };
  }

  function remove(login: string, token: unknown) {
    return app.inject({
      method: 'DELETE',
      url: `/api/accounts/${login}`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ token }),
    });
  }

  async function count(table: string, where = 'true') {
    const result = await testDb.db.query<{ total: string }>(
      `SELECT count(*) AS total FROM ${table} WHERE ${where}`,
    );

    return Number(result.rows[0]?.total);
  }

  it('hands out a code that is part of a repository name and expires', async () => {
    await seedAnalysis(testDb.db, 'code-user', [{ fullName: 'code-user/a' }]);

    const { response, body } = await challenge('Code-User');

    expect(response.statusCode).toBe(200);
    expect(body.token).toMatch(/^[a-f0-9]{32}$/);
    expect(body.repoName).toBe(`repo-health-delete-${body.token}`);
    expect(body.expiresAt).toBe('2026-12-04T12:30:00.000Z');
  });

  it('does not store the code itself', async () => {
    await seedAnalysis(testDb.db, 'hash-user', [{ fullName: 'hash-user/a' }]);

    const { body } = await challenge('hash-user');
    const stored = await testDb.db.query<{ token_hash: string }>(
      'SELECT token_hash FROM deletion_challenges',
    );

    expect(stored.rows.map((row) => row.token_hash)).not.toContain(body.token);
  });

  it('deletes everything about the account once the owner has created the repository', async () => {
    const { analysisId } = await seedAnalysis(testDb.db, 'gone-user', [
      { fullName: 'gone-user/a' },
      { fullName: 'gone-user/b' },
    ]);
    await seedAnalysis(testDb.db, 'stay-user', [{ fullName: 'stay-user/a' }]);
    await testDb.db.query(
      `INSERT INTO http_cache (cache_key, etag, body, fetched_at) VALUES
         ('GET https://api.github.com/users/gone-user', 'etag', '{}', now()),
         ('GET https://api.github.com/users/gone-user/repos?per_page=100', 'etag', '[]', now()),
         ('GET https://api.github.com/repos/gone-user/a/git/trees/main?recursive=1', 'etag', '{}', now()),
         ('GET https://api.github.com/repos/gone-user-two/a', 'etag', '{}', now()),
         ('GET https://api.github.com/users/stay-user', 'etag', '{}', now())`,
    );

    const { body } = await challenge('gone-user');

    github.existingRepos.add(`gone-user/${body.repoName}`);

    const response = await remove('gone-user', body.token);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ deleted: true, analyses: 1 });
    expect(await count('github_accounts', `login = 'gone-user'`)).toBe(0);
    expect(await count('analyses', `id = '${analysisId}'`)).toBe(0);
    expect(await count('repo_snapshots', `full_name LIKE 'gone-user/%'`)).toBe(0);
    expect(await count('rule_results', 'true')).toBeGreaterThan(0);
    expect(
      await count(
        'deletion_challenges',
        `token_hash = encode(sha256('${body.token}'::bytea), 'hex')`,
      ),
    ).toBe(0);
    // Only the cached answers about this account are gone.
    expect(
      await count('http_cache', `cache_key LIKE '%gone-user/%' OR cache_key LIKE '%/gone-user'`),
    ).toBe(0);
    expect(await count('http_cache', `cache_key LIKE '%gone-user-two%'`)).toBe(1);
    expect(await count('http_cache', `cache_key LIKE '%stay-user%'`)).toBe(1);
    expect(await count('github_accounts', `login = 'stay-user'`)).toBe(1);
    expect(github.repoChecks).toEqual([`gone-user/${body.repoName}`]);
  });

  it('answers 404 afterwards, because nothing is stored any more', async () => {
    await seedAnalysis(testDb.db, 'twice-user', [{ fullName: 'twice-user/a' }]);

    const { body } = await challenge('twice-user');

    github.existingRepos.add(`twice-user/${body.repoName}`);
    await remove('twice-user', body.token);

    const again = await remove('twice-user', body.token);
    const history = await app.inject({ method: 'GET', url: '/api/accounts/twice-user/history' });

    expect(again.statusCode).toBe(404);
    expect(history.statusCode).toBe(404);
  });

  it('refuses when the repository has not been created, and keeps the data', async () => {
    await seedAnalysis(testDb.db, 'keep-user', [{ fullName: 'keep-user/a' }]);

    const { body } = await challenge('keep-user');
    const response = await remove('keep-user', body.token);

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('NOT_VERIFIED');
    expect(response.json().error.message).toContain(body.repoName);
    expect(await count('github_accounts', `login = 'keep-user'`)).toBe(1);
  });

  it('does not accept a repository that belongs to someone else', async () => {
    await seedAnalysis(testDb.db, 'victim', [{ fullName: 'victim/a' }]);

    const { body } = await challenge('victim');

    // The repository exists, but under another account.
    github.existingRepos.add(`attacker/${body.repoName}`);

    expect((await remove('victim', body.token)).statusCode).toBe(403);
    expect(await count('github_accounts', `login = 'victim'`)).toBe(1);
  });

  it('does not accept a code made for another account', async () => {
    await seedAnalysis(testDb.db, 'first-user', [{ fullName: 'first-user/a' }]);
    await seedAnalysis(testDb.db, 'second-user', [{ fullName: 'second-user/a' }]);

    const { body } = await challenge('first-user');

    github.existingRepos.add(`second-user/${body.repoName}`);

    expect((await remove('second-user', body.token)).statusCode).toBe(403);
    expect(github.repoChecks).toEqual([]);
    expect(await count('github_accounts', `login = 'second-user'`)).toBe(1);
  });

  it('does not accept an expired code', async () => {
    await seedAnalysis(testDb.db, 'late-user', [{ fullName: 'late-user/a' }]);

    const { body } = await challenge('late-user');

    github.existingRepos.add(`late-user/${body.repoName}`);
    clock = new Date(NOW.getTime() + 31 * 60_000);

    const response = await remove('late-user', body.token);

    expect(response.statusCode).toBe(403);
    expect(await count('github_accounts', `login = 'late-user'`)).toBe(1);
  });

  it('only keeps the newest code of an account', async () => {
    await seedAnalysis(testDb.db, 'renew-user', [{ fullName: 'renew-user/a' }]);

    const first = await challenge('renew-user');
    const second = await challenge('renew-user');

    github.existingRepos.add(`renew-user/${first.body.repoName}`);

    expect((await remove('renew-user', first.body.token)).statusCode).toBe(403);

    github.existingRepos.add(`renew-user/${second.body.repoName}`);

    expect((await remove('renew-user', second.body.token)).statusCode).toBe(200);
  });

  it('waits while an analysis of the account is still running', async () => {
    const { analysisId } = await seedAnalysis(testDb.db, 'busy-user', [
      { fullName: 'busy-user/a' },
    ]);
    await setAnalysisStatus(testDb.db, analysisId, 'running');

    const { body } = await challenge('busy-user');

    github.existingRepos.add(`busy-user/${body.repoName}`);

    const response = await remove('busy-user', body.token);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('ANALYSIS_RUNNING');
    expect(await count('github_accounts', `login = 'busy-user'`)).toBe(1);
  });

  it('says so when GitHub cannot be asked', async () => {
    await seedAnalysis(testDb.db, 'down-user', [{ fullName: 'down-user/a' }]);

    const { body } = await challenge('down-user');

    github.fail = new RateLimitError(NOW.getTime() / 1000 + 600);

    const response = await remove('down-user', body.token);

    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe('GITHUB_UNAVAILABLE');
    expect(await count('github_accounts', `login = 'down-user'`)).toBe(1);
  });

  it.each([undefined, null, 5, '', 'short', 'Z'.repeat(32), '../../etc/passwd'])(
    'rejects the malformed code %j',
    async (token) => {
      await seedAnalysis(testDb.db, 'bad-code', [{ fullName: 'bad-code/a' }]);

      const response = await remove('bad-code', token);

      expect(response.statusCode).toBe(400);
      expect(github.repoChecks).toEqual([]);
    },
  );

  it.each(['nobody-here', '..', '-bad', 'x'.repeat(40)])(
    'answers 404 for the account %j',
    async (login) => {
      expect((await challenge(login)).response.statusCode).toBe(404);
      expect((await remove(login, 'a'.repeat(32))).statusCode).toBe(404);
    },
  );
});
