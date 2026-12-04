import type { FastifyInstance } from 'fastify';
import * as z from 'zod';
import { findAccount, findActiveAnalysis, listFinishedAnalyses } from '../../db/analyses.js';
import {
  CHALLENGE_PREFIX,
  createChallenge,
  deleteAccountData,
  isChallengeValid,
} from '../../db/deletion.js';
import { NotFoundError, RateLimitError } from '../../github/errors.js';
import { isValidLogin } from '../../login.js';
import { RULESET_VERSION } from '../../scoring/config.js';
import type { AppDeps } from '../app.js';
import { ApiError } from '../errors.js';

const HISTORY_LIMIT = 30;

const CHALLENGE_TTL_MS = 30 * 60_000;
const DELETIONS_PER_HOUR = 10;

const DeleteBody = z.object({ token: z.string().regex(/^[a-f0-9]{32}$/) });

const LoginParams = z.object({ login: z.string().max(100) });

function notFound(): ApiError {
  return new ApiError(404, 'NOT_FOUND', 'No analysis of this account was found');
}

async function loadAccount(deps: AppDeps, params: unknown) {
  const parsed = LoginParams.safeParse(params);

  if (!parsed.success || !isValidLogin(parsed.data.login)) {
    throw notFound();
  }

  const account = await findAccount(deps.db, parsed.data.login);

  if (account === null) {
    throw notFound();
  }

  return account;
}

async function ownsAccount(deps: AppDeps, login: string, repoName: string): Promise<boolean> {
  try {
    return await deps.github.repoExists(login, repoName);
  } catch (error) {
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

    if (error instanceof NotFoundError) {
      return false;
    }

    throw new ApiError(
      503,
      'GITHUB_UNAVAILABLE',
      'GitHub is not available right now, try again later',
    );
  }
}

export async function registerAccountRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const rateLimit = {
    config: {
      rateLimit: { max: deps.analysesPerHour ?? DELETIONS_PER_HOUR, timeWindow: '1 hour' },
    },
  };
  const now = () => (deps.now ?? (() => new Date()))();
  app.get('/api/accounts/:login/history', async (request) => {
    const params = LoginParams.safeParse(request.params);

    if (!params.success || !isValidLogin(params.data.login)) {
      throw notFound();
    }

    const account = await findAccount(deps.db, params.data.login);

    if (account === null) {
      throw notFound();
    }

    const finished = await listFinishedAnalyses(deps.db, account.id, HISTORY_LIMIT);

    return {
      login: account.login,
      entries: finished.map((analysis) => ({
        id: analysis.id,
        rulesetVersion: analysis.rulesetVersion,
        stale: analysis.rulesetVersion !== RULESET_VERSION,
        includeForks: analysis.includeForks,
        profileScore: analysis.profileScore,
        reposAnalyzed: analysis.reposAnalyzed,
        finishedAt: analysis.finishedAt,
      })),
    };
  });

  // Step one of deleting the data of an account: a token to publish as a repository name.
  app.post('/api/accounts/:login/deletion', rateLimit, async (request) => {
    const account = await loadAccount(deps, request.params);
    const expiresAt = new Date(now().getTime() + CHALLENGE_TTL_MS);
    const token = await createChallenge(deps.db, account.id, expiresAt);

    return {
      token,
      repoName: `${CHALLENGE_PREFIX}${token}`,
      expiresAt,
    };
  });

  // Step two: the owner has created that repository, which only the owner can do.
  app.delete('/api/accounts/:login', rateLimit, async (request) => {
    const account = await loadAccount(deps, request.params);
    const { token } = DeleteBody.parse(request.body);

    if (!(await isChallengeValid(deps.db, account.id, token, now()))) {
      throw new ApiError(403, 'NOT_VERIFIED', 'This deletion code is not valid or has expired');
    }

    if (!(await ownsAccount(deps, account.login, `${CHALLENGE_PREFIX}${token}`))) {
      throw new ApiError(
        403,
        'NOT_VERIFIED',
        `Create a public repository named ${CHALLENGE_PREFIX}${token} on this GitHub account, then try again`,
      );
    }

    if ((await findActiveAnalysis(deps.db, account.id)) !== null) {
      throw new ApiError(
        409,
        'ANALYSIS_RUNNING',
        'An analysis of this account is still running, try again when it has finished',
      );
    }

    const deleted = await deleteAccountData(deps.db, account.id, account.login);

    return { deleted: true, analyses: deleted.analyses };
  });
}
