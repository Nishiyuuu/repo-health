import { ApiError } from '../api/errors.js';
import {
  createAnalysis,
  findAccount,
  findActiveAnalysis,
  findFreshAnalysis,
  findLatestAnalysis,
  upsertAccount,
  type Analysis,
} from '../db/analyses.js';
import type { Db } from '../db/pool.js';
import type { GitHubClient } from '../github/client.js';
import { NotFoundError, RateLimitError } from '../github/errors.js';
import { isValidLogin } from '../login.js';
import { enqueue } from '../queue/queue.js';
import { RULESET_VERSION } from '../scoring/config.js';

export const REFRESH_COOLDOWN_MS = 10 * 60_000;

export type StartInput = {
  login: string;
  includeForks: boolean;
  refresh: boolean;
};

export type StartResult = {
  analysis: Analysis;
  login: string;
  // none: a new analysis was queued. active: one is already running. cached: a fresh result exists.
  reuse: 'none' | 'active' | 'cached';
};

export type ServiceDeps = {
  db: Db;
  github: Pick<GitHubClient, 'getUser'>;
  cacheTtlHours: number;
  now?: () => Date;
};

async function lookUpUser(deps: ServiceDeps, login: string): Promise<{ id: number } | null> {
  try {
    const user = await deps.github.getUser(login);

    return { id: user.id };
  } catch (error) {
    if (error instanceof NotFoundError) {
      throw new ApiError(404, 'USER_NOT_FOUND', `GitHub user "${login}" was not found`);
    }

    if (error instanceof RateLimitError) {
      throw new ApiError(
        503,
        'GITHUB_UNAVAILABLE',
        'GitHub rate limit is used up, try again later',
        {
          retryAt: error.resetAt.toISOString(),
        },
      );
    }

    throw new ApiError(
      503,
      'GITHUB_UNAVAILABLE',
      'GitHub is not available right now, try again later',
    );
  }
}

export async function startAnalysis(deps: ServiceDeps, input: StartInput): Promise<StartResult> {
  if (!isValidLogin(input.login)) {
    throw new ApiError(400, 'INVALID_LOGIN', 'This is not a valid GitHub login');
  }

  const now = (deps.now ?? (() => new Date()))();
  const known = await findAccount(deps.db, input.login);
  const user = known?.githubId == null ? await lookUpUser(deps, input.login) : null;
  const client = await deps.db.connect();

  try {
    await client.query('BEGIN');
    // Two requests for the same login must not both create an analysis.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.login.toLowerCase()]);

    const account = await upsertAccount(client, input.login, user?.id);
    const active = await findActiveAnalysis(client, account.id);

    if (active !== null) {
      await client.query('COMMIT');

      return { analysis: active, login: account.login, reuse: 'active' };
    }

    if (!input.refresh) {
      const since = new Date(now.getTime() - deps.cacheTtlHours * 3_600_000);
      const fresh = await findFreshAnalysis(
        client,
        account.id,
        RULESET_VERSION,
        input.includeForks,
        since,
      );

      if (fresh !== null) {
        await client.query('COMMIT');

        return { analysis: fresh, login: account.login, reuse: 'cached' };
      }
    } else {
      const latest = await findLatestAnalysis(client, account.id);
      const retryAt =
        latest === null ? null : new Date(latest.createdAt.getTime() + REFRESH_COOLDOWN_MS);

      if (retryAt !== null && retryAt > now) {
        throw new ApiError(
          429,
          'TOO_MANY_REQUESTS',
          'This account was analysed a moment ago, wait a little',
          {
            retryAt: retryAt.toISOString(),
          },
        );
      }
    }

    const analysis = await createAnalysis(client, {
      accountId: account.id,
      rulesetVersion: RULESET_VERSION,
      includeForks: input.includeForks,
    });
    await enqueue(client, { analysisId: analysis.id, kind: 'list_repos', payload: {} });
    await client.query('COMMIT');

    return { analysis, login: account.login, reuse: 'none' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
