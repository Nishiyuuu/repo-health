import type { FastifyInstance } from 'fastify';
import * as z from 'zod';
import { categoryScores } from '../../analysis/report.js';
import { startAnalysis } from '../../analysis/service.js';
import { getAnalysis, type Analysis } from '../../db/analyses.js';
import {
  getLoginOfAnalysis,
  getRuleResults,
  getScoredResults,
  getSnapshot,
  listSnapshots,
  type SnapshotRow,
} from '../../db/reports.js';
import { RULESET_VERSION } from '../../scoring/config.js';
import { buildFixList } from '../../scoring/fixes.js';
import { findRule } from '../../scoring/ruleset.js';
import type { AppDeps } from '../app.js';
import { ApiError } from '../errors.js';

const DEFAULT_ANALYSES_PER_HOUR = 10;

const StartBody = z.object({
  login: z.string().min(1).max(100),
  includeForks: z.boolean().default(false),
  refresh: z.boolean().default(false),
});

const IdParams = z.object({ id: z.uuid() });
const RepoParams = z.object({ id: z.uuid(), repoId: z.coerce.number().int().positive() });

const ReposQuery = z.object({
  sort: z.enum(['score', 'name', 'pushed']).default('score'),
  order: z.enum(['asc', 'desc']).default('desc'),
  type: z.enum(['code', 'docs', 'config']).optional(),
  show: z.enum(['analyzed', 'skipped', 'all']).default('all'),
  q: z.string().max(100).optional(),
});

// A path that cannot be an id is just a path that does not exist.
function parseParams<T>(schema: z.ZodType<T>, params: unknown): T {
  const parsed = schema.safeParse(params);

  if (!parsed.success) {
    throw notFound();
  }

  return parsed.data;
}

function notFound(): ApiError {
  return new ApiError(404, 'NOT_FOUND', 'Analysis not found');
}

function repoView(row: SnapshotRow) {
  return {
    id: row.id,
    fullName: row.fullName,
    description: row.description,
    language: row.language,
    topics: row.topics,
    isFork: row.isFork,
    isArchived: row.isArchived,
    pushedAt: row.pushedAt,
    repoType: row.repoType,
    treeTruncated: row.treeTruncated,
    score: row.score,
    skippedReason: row.skippedReason,
  };
}

async function loadAnalysis(deps: AppDeps, id: string): Promise<Analysis> {
  const analysis = await getAnalysis(deps.db, id);

  if (analysis === null) {
    throw notFound();
  }

  return analysis;
}

function progressOf(analysis: Analysis, rows: SnapshotRow[]) {
  const finished = rows.filter(
    (row) =>
      row.skippedReason === null ||
      ['not_found', 'empty', 'fetch_failed'].includes(row.skippedReason),
  ).length;

  return { finished, planned: analysis.reposAnalyzed };
}

export async function summaryOf(deps: AppDeps, analysis: Analysis) {
  const rows = await listSnapshots(deps.db, analysis.id);
  const scored = await getScoredResults(deps.db, analysis.id);
  const skipped: Record<string, number> = {};

  for (const row of rows) {
    if (row.skippedReason !== null) {
      skipped[row.skippedReason] = (skipped[row.skippedReason] ?? 0) + 1;
    }
  }

  const done = analysis.status === 'done';

  return {
    id: analysis.id,
    login: await getLoginOfAnalysis(deps.db, analysis.id),
    status: analysis.status,
    rulesetVersion: analysis.rulesetVersion,
    stale: analysis.rulesetVersion !== RULESET_VERSION,
    includeForks: analysis.includeForks,
    profileScore: analysis.profileScore,
    reposTotal: analysis.reposTotal,
    reposAnalyzed: analysis.reposAnalyzed,
    resumeAt: analysis.resumeAt,
    errorCode: analysis.errorCode,
    createdAt: analysis.createdAt,
    finishedAt: analysis.finishedAt,
    progress: progressOf(analysis, rows),
    skipped,
    categories: done ? categoryScores(scored) : [],
    fixes: done ? buildFixList(scored.map((repo) => ({ ...repo }))) : [],
  };
}

const HEARTBEAT_MS = 15_000;
const MAX_STREAM_MS = 15 * 60_000;
const FINAL_STATUSES = ['done', 'failed'];

async function progressEvent(deps: AppDeps, id: string) {
  const analysis = await getAnalysis(deps.db, id);

  if (analysis === null) {
    return null;
  }

  const rows = await listSnapshots(deps.db, id);

  return {
    status: analysis.status,
    progress: progressOf(analysis, rows),
    profileScore: analysis.profileScore,
    resumeAt: analysis.resumeAt,
    errorCode: analysis.errorCode,
  };
}

export async function registerAnalysisRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.post(
    '/api/analyses',
    {
      config: {
        rateLimit: { max: deps.analysesPerHour ?? DEFAULT_ANALYSES_PER_HOUR, timeWindow: '1 hour' },
      },
    },
    async (request, reply) => {
      const body = StartBody.parse(request.body);
      const result = await startAnalysis(
        {
          db: deps.db,
          github: deps.github,
          cacheTtlHours: deps.config.cacheTtlHours,
          ...(deps.now === undefined ? {} : { now: deps.now }),
        },
        body,
      );

      return reply.status(result.reuse === 'cached' ? 200 : 202).send({
        id: result.analysis.id,
        login: result.login,
        status: result.analysis.status,
        reuse: result.reuse,
      });
    },
  );

  app.get('/api/analyses/:id', async (request) => {
    const { id } = parseParams(IdParams, request.params);

    return summaryOf(deps, await loadAnalysis(deps, id));
  });

  app.get('/api/analyses/:id/repos', async (request) => {
    const { id } = parseParams(IdParams, request.params);
    const query = ReposQuery.parse(request.query);

    await loadAnalysis(deps, id);

    const needle = query.q?.toLowerCase();
    const rows = (await listSnapshots(deps.db, id)).filter((row) => {
      const analyzed = row.skippedReason === null;

      return (
        (query.show === 'all' || (query.show === 'analyzed') === analyzed) &&
        (query.type === undefined || row.repoType === query.type) &&
        (needle === undefined || row.fullName.toLowerCase().includes(needle))
      );
    });
    const direction = query.order === 'asc' ? 1 : -1;

    rows.sort((a, b) => {
      if (query.sort === 'name') {
        return a.fullName.localeCompare(b.fullName) * direction;
      }

      const left = query.sort === 'pushed' ? (a.pushedAt?.getTime() ?? 0) : (a.score ?? -1);
      const right = query.sort === 'pushed' ? (b.pushedAt?.getTime() ?? 0) : (b.score ?? -1);

      return (left - right) * direction || a.fullName.localeCompare(b.fullName);
    });

    return { repos: rows.map(repoView) };
  });

  app.get('/api/analyses/:id/repos/:repoId', async (request) => {
    const { id, repoId } = parseParams(RepoParams, request.params);

    await loadAnalysis(deps, id);

    const snapshot = await getSnapshot(deps.db, id, repoId);

    if (snapshot === null) {
      throw new ApiError(404, 'NOT_FOUND', 'Repository not found in this analysis');
    }

    const results = await getRuleResults(deps.db, snapshot.id);

    return {
      ...repoView(snapshot),
      rules: results.map((result) => {
        const rule = findRule(result.ruleId);

        return {
          ...result,
          title: rule?.title ?? result.ruleId,
          category: rule?.category ?? null,
          effort: rule?.effort ?? null,
        };
      }),
    };
  });

  app.get('/api/analyses/:id/events', async (request, reply) => {
    const { id } = parseParams(IdParams, request.params);

    await loadAnalysis(deps, id);
    reply.hijack();

    const res = reply.raw;
    const origin = deps.config.frontendOrigin;
    const intervalMs = deps.eventIntervalMs ?? 1000;
    const startedAt = Date.now();
    let lastSent = '';
    let lastWrite = Date.now();
    let closed = false;

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'access-control-allow-origin': origin,
      vary: 'Origin',
    });
    request.raw.on('close', () => {
      closed = true;
    });

    while (!closed) {
      const event = await progressEvent(deps, id);

      if (event === null) {
        break;
      }

      const data = JSON.stringify(event);

      if (data !== lastSent) {
        res.write(`event: progress\ndata: ${data}\n\n`);
        lastSent = data;
        lastWrite = Date.now();
      } else if (Date.now() - lastWrite > HEARTBEAT_MS) {
        res.write(': keep-alive\n\n');
        lastWrite = Date.now();
      }

      if (FINAL_STATUSES.includes(event.status) || Date.now() - startedAt > MAX_STREAM_MS) {
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }

    res.end();
  });
}
