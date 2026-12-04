import { randomUUID } from 'node:crypto';
import { createPool, type Db } from '../../src/db/pool.js';
import { migrate } from '../../src/db/migrate.js';

try {
  process.loadEnvFile('.env');
} catch {
  // no .env file, rely on the real environment
}

export const databaseUrl = process.env['DATABASE_URL'];

export type TestDb = { db: Db; drop: () => Promise<void> };

export async function createTestDb(): Promise<TestDb> {
  if (databaseUrl === undefined) {
    throw new Error('DATABASE_URL is not set');
  }

  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = createPool(databaseUrl);
  await admin.query(`CREATE SCHEMA ${schema}`);

  const db = createPool(databaseUrl, schema);
  await migrate(db);

  return {
    db,
    drop: async () => {
      await db.end();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    },
  };
}
