import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { sep } from 'node:path';
import { ZodError } from 'zod';
import type { Config } from '../config.js';
import type { Db } from '../db/pool.js';
import { loadRateLimit } from '../db/rate-limit-state.js';
import type { GitHubClient } from '../github/client.js';
import type { Metrics } from '../metrics.js';
import { describeMethodology } from '../scoring/methodology.js';
import { ApiError, errorBody } from './errors.js';
import { registerAccountRoutes } from './routes/accounts.js';
import { registerAnalysisRoutes } from './routes/analyses.js';

const DEFAULT_RATE_LIMIT_THRESHOLD = 50;

export type AppDeps = {
  db: Db;
  github: Pick<GitHubClient, 'getUser' | 'repoExists'>;
  config: Pick<Config, 'frontendOrigin' | 'trustProxy' | 'cacheTtlHours'>;
  now?: () => Date;
  analysesPerHour?: number;
  eventIntervalMs?: number;
  metrics?: Metrics;
  rateLimitThreshold?: number;
  // Folder with the built web app. When set, the API also serves it.
  webDir?: string;
};

// A browser address that the web app handles itself. Anything under /api, the operational
// endpoints and anything that looks like a file stay real 404s.
function isPageRequest(method: string, url: string): boolean {
  const path = url.split('?')[0] ?? '';

  return (
    method === 'GET' &&
    !path.startsWith('/api/') &&
    path !== '/health' &&
    path !== '/metrics' &&
    !/\.[a-z0-9]+$/i.test(path)
  );
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    trustProxy: deps.config.trustProxy,
    bodyLimit: 2048,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives:
        deps.webDir === undefined
          ? { defaultSrc: ["'none'"], frameAncestors: ["'none'"] }
          : {
              defaultSrc: ["'none'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'"],
              fontSrc: ["'self'"],
              imgSrc: ["'self'", 'data:'],
              connectSrc: ["'self'"],
              baseUri: ["'self'"],
              formAction: ["'self'"],
              frameAncestors: ["'none'"],
            },
    },
    referrerPolicy: { policy: 'no-referrer' },
  });
  await app.register(cors, {
    origin: [deps.config.frontendOrigin],
    methods: ['GET', 'POST', 'DELETE'],
  });
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply
        .status(error.statusCode)
        .send(errorBody(error.code, error.message, error.details));
    }

    if (error instanceof ZodError) {
      return reply
        .status(400)
        .send(errorBody('VALIDATION_ERROR', 'The request is not valid', error.issues));
    }

    const status =
      typeof error === 'object' && error !== null && 'statusCode' in error
        ? Number(error.statusCode)
        : 500;

    if (status === 413) {
      return reply
        .status(413)
        .send(errorBody('PAYLOAD_TOO_LARGE', 'The request body is too large'));
    }

    if (status === 429) {
      return reply
        .status(429)
        .send(errorBody('TOO_MANY_REQUESTS', 'Too many requests, try again later'));
    }

    if (status >= 400 && status < 500) {
      return reply.status(status).send(errorBody('VALIDATION_ERROR', 'The request is not valid'));
    }

    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'unhandled error',
        error: error instanceof Error ? error.message : 'unknown',
      }),
    );

    return reply.status(500).send(errorBody('INTERNAL_ERROR', 'Something went wrong'));
  });

  if (deps.webDir !== undefined) {
    await app.register(fastifyStatic, {
      root: deps.webDir,
      wildcard: false,
      cacheControl: false,
      setHeaders(res, path) {
        // Files in /assets have a hash in their name, so they never change under the same URL.
        res.header(
          'cache-control',
          path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (deps.webDir !== undefined && isPageRequest(request.method, request.url)) {
      return reply.sendFile('index.html');
    }

    return reply.status(404).send(errorBody('NOT_FOUND', 'Not found'));
  });

  app.get('/health', async (_request, reply) => {
    try {
      await deps.db.query('SELECT 1');

      return { status: 'ok' };
    } catch {
      return reply.status(503).send({ status: 'unavailable' });
    }
  });

  app.get('/api/methodology', async () => describeMethodology());

  // Tells whether new analyses have to wait for GitHub, so the page can say so up front.
  app.get('/api/status', async () => {
    const info = await loadRateLimit(deps.db);
    const now = (deps.now ?? (() => new Date()))();
    const paused =
      info !== null &&
      info.remaining < (deps.rateLimitThreshold ?? DEFAULT_RATE_LIMIT_THRESHOLD) &&
      info.resetAt > now;

    return { github: { paused, resumeAt: paused ? info.resetAt : null } };
  });

  app.get('/metrics', async (_request, reply) => {
    if (deps.metrics === undefined) {
      return reply.status(404).send(errorBody('NOT_FOUND', 'Not found'));
    }

    return reply.header('content-type', 'text/plain; version=0.0.4').send(deps.metrics.render());
  });

  await registerAnalysisRoutes(app, deps);
  await registerAccountRoutes(app, deps);

  return app;
}
