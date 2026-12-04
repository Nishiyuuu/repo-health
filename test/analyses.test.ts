import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAnalysis,
  getAnalysis,
  setAnalysisStatus,
  upsertAccount,
} from '../src/db/analyses.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

describe.skipIf(databaseUrl === undefined)('accounts and analyses', () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  it('stores the login in lower case', async () => {
    const account = await upsertAccount(testDb.db, 'OctoCat', 583231);

    expect(account.login).toBe('octocat');
    expect(account.githubId).toBe(583231);
  });

  it('returns the same account for the same login in any case', async () => {
    const first = await upsertAccount(testDb.db, 'Same-User');
    const second = await upsertAccount(testDb.db, 'same-user');

    expect(second.id).toBe(first.id);
  });

  it('keeps a known github id when a later call has none', async () => {
    await upsertAccount(testDb.db, 'keeper', 42);

    const again = await upsertAccount(testDb.db, 'keeper');

    expect(again.githubId).toBe(42);
  });

  it('creates an analysis with defaults', async () => {
    const account = await upsertAccount(testDb.db, 'defaults');

    const analysis = await createAnalysis(testDb.db, {
      accountId: account.id,
      rulesetVersion: 'v1',
    });

    expect(analysis.status).toBe('queued');
    expect(analysis.maxRepos).toBe(30);
    expect(analysis.includeForks).toBe(false);
    expect(analysis.profileScore).toBeNull();
    expect(analysis.accountId).toBe(account.id);
  });

  it('reads an analysis back by id', async () => {
    const account = await upsertAccount(testDb.db, 'readback');
    const created = await createAnalysis(testDb.db, {
      accountId: account.id,
      rulesetVersion: 'v1',
      maxRepos: 10,
      includeForks: true,
    });

    const found = await getAnalysis(testDb.db, created.id);

    expect(found).toEqual(created);
    expect(found?.maxRepos).toBe(10);
  });

  it('returns null for an unknown id', async () => {
    expect(await getAnalysis(testDb.db, '00000000-0000-0000-0000-000000000000')).toBeNull();
  });
});

describe.skipIf(databaseUrl === undefined)('setAnalysisStatus', () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  async function freshAnalysis(login: string) {
    const account = await upsertAccount(testDb.db, login);

    return createAnalysis(testDb.db, { accountId: account.id, rulesetVersion: 'v1' });
  }

  it('changes the status and keeps the analysis unfinished', async () => {
    const analysis = await freshAnalysis('status-a');

    await setAnalysisStatus(testDb.db, analysis.id, 'running');

    const found = await getAnalysis(testDb.db, analysis.id);
    expect(found?.status).toBe('running');
    expect(found?.finishedAt).toBeNull();
  });

  it('stores the time to resume when waiting for the rate limit', async () => {
    const analysis = await freshAnalysis('status-b');
    const resumeAt = new Date('2026-12-04T12:00:00Z');

    await setAnalysisStatus(testDb.db, analysis.id, 'waiting_rate_limit', { resumeAt });

    const found = await getAnalysis(testDb.db, analysis.id);
    expect(found?.status).toBe('waiting_rate_limit');
    expect(found?.resumeAt).toEqual(resumeAt);
  });

  it('records an error code and the finish time', async () => {
    const analysis = await freshAnalysis('status-c');

    await setAnalysisStatus(testDb.db, analysis.id, 'failed', {
      errorCode: 'USER_NOT_FOUND',
      finished: true,
    });

    const found = await getAnalysis(testDb.db, analysis.id);
    expect(found?.errorCode).toBe('USER_NOT_FOUND');
    expect(found?.finishedAt).not.toBeNull();
  });

  it('clears the resume time when the status changes again', async () => {
    const analysis = await freshAnalysis('status-d');
    await setAnalysisStatus(testDb.db, analysis.id, 'waiting_rate_limit', {
      resumeAt: new Date('2026-12-04T12:00:00Z'),
    });

    await setAnalysisStatus(testDb.db, analysis.id, 'running');

    expect((await getAnalysis(testDb.db, analysis.id))?.resumeAt).toBeNull();
  });
});
