import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { Config } from '../config.js';
import type { Db } from '../db/pool.js';
import type { GitHubClient } from '../github/client.js';
import type { Metrics } from '../metrics.js';
import { describeMethodology } from '../scoring/methodology.js';
import { ApiError, errorBody } from './errors.js';
import { registerAnalysisRoutes } from './routes/analyses.js';

export type AppDeps = {
  db: Db;
  github: Pick<GitHubClient, 'getUser'>;
  config: Pick<Config, 'frontendOrigin' | 'trustProxy' | 'cacheTtlHours'>;
  now?: () => Date;
  analysesPerHour?: number;
  eventIntervalMs?: number;
  metrics?: Metrics;
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    trustProxy: deps.config.trustProxy,
    bodyLimit: 2048,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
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

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send(errorBody('NOT_FOUND', 'Not found')),
  );

  app.get('/health', async (_request, reply) => {
    try {
      await deps.db.query('SELECT 1');

      return { status: 'ok' };
    } catch {
      return reply.status(503).send({ status: 'unavailable' });
    }
  });

  app.get('/api/methodology', async () => describeMethodology());

  app.get('/metrics', async (_request, reply) => {
    if (deps.metrics === undefined) {
      return reply.status(404).send(errorBody('NOT_FOUND', 'Not found'));
    }

    return reply.header('content-type', 'text/plain; version=0.0.4').send(deps.metrics.render());
  });

  await registerAnalysisRoutes(app, deps);

  return app;
}
