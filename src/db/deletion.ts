import { createHash, randomBytes } from 'node:crypto';
import type { Db, Queryable } from './pool.js';

export const CHALLENGE_PREFIX = 'repo-health-delete-';

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// The token is part of a public repository name, so it is not a secret. It only has to be
// impossible to guess, so that nobody can prepare a matching repository for someone else.
export async function createChallenge(
  db: Queryable,
  accountId: number,
  expiresAt: Date,
): Promise<string> {
  const token = randomBytes(16).toString('hex');

  await db.query('DELETE FROM deletion_challenges WHERE account_id = $1', [accountId]);
  await db.query(
    'INSERT INTO deletion_challenges (token_hash, account_id, expires_at) VALUES ($1, $2, $3)',
    [hash(token), accountId, expiresAt],
  );

  return token;
}

export async function isChallengeValid(
  db: Queryable,
  accountId: number,
  token: string,
  now: Date,
): Promise<boolean> {
  const result = await db.query(
    `SELECT 1 FROM deletion_challenges
     WHERE token_hash = $1 AND account_id = $2 AND expires_at > $3`,
    [hash(token), accountId, now],
  );

  return result.rows.length > 0;
}

export type Deleted = { analyses: number };

// Removes the account and, through the foreign keys, its analyses, snapshots, rule results,
// jobs and challenges. Saved GitHub answers about the account go too.
export async function deleteAccountData(
  db: Db,
  accountId: number,
  login: string,
): Promise<Deleted> {
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    const count = await client.query<{ total: string }>(
      'SELECT count(*) AS total FROM analyses WHERE account_id = $1',
      [accountId],
    );

    // A login only has letters, digits and hyphens, so it holds no LIKE wildcards.
    await client.query(
      `DELETE FROM http_cache
       WHERE cache_key ILIKE $1 OR cache_key ILIKE $2 OR cache_key ILIKE $3`,
      [
        `GET https://api.github.com/users/${login}`,
        `GET https://api.github.com/users/${login}/%`,
        `GET https://api.github.com/repos/${login}/%`,
      ],
    );
    await client.query('DELETE FROM github_accounts WHERE id = $1', [accountId]);
    await client.query('COMMIT');

    return { analyses: Number(count.rows[0]?.total ?? 0) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
