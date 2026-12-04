import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAnalysis, getAnalysis, upsertAccount } from '../src/db/analyses.js';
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
