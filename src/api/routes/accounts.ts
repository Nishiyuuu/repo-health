import type { FastifyInstance } from 'fastify';
import * as z from 'zod';
import { findAccount, listFinishedAnalyses } from '../../db/analyses.js';
import { isValidLogin } from '../../login.js';
import { RULESET_VERSION } from '../../scoring/config.js';
import type { AppDeps } from '../app.js';
import { ApiError } from '../errors.js';

const HISTORY_LIMIT = 30;

const LoginParams = z.object({ login: z.string().max(100) });

function notFound(): ApiError {
  return new ApiError(404, 'NOT_FOUND', 'No analysis of this account was found');
}

export async function registerAccountRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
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
}
