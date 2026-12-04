import type { FastifyInstance } from 'fastify';
import { buildApp, type AppDeps } from '../../src/api/app.js';
import { NotFoundError } from '../../src/github/errors.js';
import type { Db } from '../../src/db/pool.js';

export const FRONTEND = 'http://localhost:5173';

export type FakeGitHub = AppDeps['github'] & { lookups: string[] };

export function fakeGitHub(knownUsers: Record<string, number> = { octocat: 583231 }): FakeGitHub {
  const lookups: string[] = [];

  return {
    lookups,
    async getUser(login: string) {
      lookups.push(login);
      const id = knownUsers[login.toLowerCase()];

      if (id === undefined) {
        throw new NotFoundError(`/users/${login}`);
      }

      return { login, id };
    },
  };
}

export async function makeApp(
  db: Db,
  overrides: Partial<AppDeps> = {},
): Promise<{ app: FastifyInstance; github: FakeGitHub }> {
  const github = fakeGitHub();
  const app = await buildApp({
    db,
    github,
    config: { frontendOrigin: FRONTEND, trustProxy: false, cacheTtlHours: 6 },
    ...overrides,
  });

  return { app, github };
}
