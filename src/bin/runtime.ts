import { loadConfig, type Config } from '../config.js';
import { PgHttpCache } from '../db/pg-cache.js';
import { createPool, type Db } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { GitHubClient } from '../github/client.js';
import { RateLimitGuard } from '../github/guard.js';
import { createLogger, type Logger } from '../log.js';
import { Metrics } from '../metrics.js';

export type Runtime = {
  config: Config;
  db: Db;
  github: GitHubClient;
  metrics: Metrics;
  log: Logger;
};

export async function createRuntime(
  env: Record<string, string | undefined> = process.env,
): Promise<Runtime> {
  const config = loadConfig(env);
  const log = createLogger();
  const metrics = new Metrics();
  metrics.describe('github_requests_total', 'Requests sent to GitHub by outcome');
  metrics.describe('github_rate_limit_remaining', 'Requests left in the current GitHub window');
  metrics.describe('jobs_total', 'Queue jobs by kind and result');
  metrics.describe('last_analysis_duration_seconds', 'Time the last finished analysis took');
  metrics.describe('analyses_finished_total', 'Analyses that reached the done state');

  const db = createPool(config.databaseUrl);
  const applied = await migrate(db);

  if (applied.length > 0) {
    log('info', 'migrations applied', { names: applied });
  }

  const github = new GitHubClient({
    ...(config.githubToken === undefined ? {} : { token: config.githubToken }),
    cache: new PgHttpCache(db),
    guard: new RateLimitGuard({ threshold: config.rateLimitThreshold }),
    metrics,
  });

  return { config, db, github, metrics, log };
}
