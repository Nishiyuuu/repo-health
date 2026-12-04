import type { CacheEntry, HttpCache } from '../github/cache.js';
import type { Db } from './pool.js';

export class PgHttpCache implements HttpCache {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  async get(key: string): Promise<CacheEntry | undefined> {
    const result = await this.db.query<{ etag: string; body: unknown }>(
      'SELECT etag, body FROM http_cache WHERE cache_key = $1',
      [key],
    );
    const row = result.rows[0];

    return row === undefined ? undefined : { etag: row.etag, body: row.body };
  }

  async set(key: string, entry: CacheEntry): Promise<void> {
    await this.db.query(
      `INSERT INTO http_cache (cache_key, etag, body, fetched_at)
       VALUES ($1, $2, $3::jsonb, now())
       ON CONFLICT (cache_key)
       DO UPDATE SET etag = EXCLUDED.etag, body = EXCLUDED.body, fetched_at = now()`,
      [key, entry.etag, JSON.stringify(entry.body)],
    );
  }
}
