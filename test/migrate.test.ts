import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createTestDb, databaseUrl, type TestDb } from './helpers/db.js';

describe.skipIf(databaseUrl === undefined)('migrate', () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  async function tableNames(): Promise<string[]> {
    const result = await testDb.db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = current_schema() ORDER BY table_name`,
    );

    return result.rows.map((row) => row.table_name);
  }

  it('creates the tables from the initial migration', async () => {
    expect(await tableNames()).toEqual(
      expect.arrayContaining([
        'analyses',
        'github_accounts',
        'http_cache',
        'jobs',
        'repo_snapshots',
        'rule_results',
        'schema_migrations',
      ]),
    );
  });

  it('does nothing when everything is already applied', async () => {
    expect(await migrate(testDb.db)).toEqual([]);
  });

  it('applies only new files and rolls back a broken one', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
    await writeFile(join(dir, '001_init.sql'), 'SELECT 1;');
    await writeFile(join(dir, '002_good.sql'), 'CREATE TABLE extra_one (id INT);');
    await writeFile(join(dir, '003_bad.sql'), 'CREATE TABLE extra_two (id INT); SELECT nope;');

    await expect(migrate(testDb.db, dir)).rejects.toThrow();

    const names = await tableNames();
    expect(names).toContain('extra_one');
    expect(names).not.toContain('extra_two');
  });
});
