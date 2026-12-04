import type { RateLimitInfo } from '../github/rate-limit.js';
import type { Queryable } from './pool.js';

const RESOURCE = 'core';

// Two processes report on the same token. Inside one window the remaining budget only goes
// down, so a report with more left than the stored one is an older one and is ignored.
export async function saveRateLimit(db: Queryable, info: RateLimitInfo): Promise<void> {
  await db.query(
    `INSERT INTO rate_limit_state (resource, limit_total, remaining, reset_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (resource) DO UPDATE
       SET limit_total = EXCLUDED.limit_total,
           remaining = EXCLUDED.remaining,
           reset_at = EXCLUDED.reset_at,
           updated_at = now()
     WHERE rate_limit_state.reset_at < EXCLUDED.reset_at
        OR rate_limit_state.remaining >= EXCLUDED.remaining`,
    [RESOURCE, info.limit, info.remaining, info.resetAt],
  );
}

export async function loadRateLimit(db: Queryable): Promise<RateLimitInfo | null> {
  const result = await db.query<{ limit_total: number; remaining: number; reset_at: Date }>(
    'SELECT limit_total, remaining, reset_at FROM rate_limit_state WHERE resource = $1',
    [RESOURCE],
  );
  const row = result.rows[0];

  return row === undefined
    ? null
    : { limit: row.limit_total, remaining: row.remaining, resetAt: row.reset_at };
}
