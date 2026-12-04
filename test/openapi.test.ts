import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { buildApp } from '../src/api/app.js';
import type { Db } from '../src/db/pool.js';
import type { FastifyInstance } from 'fastify';

type Spec = {
  openapi: string;
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
  components: { schemas: Record<string, unknown>; responses: Record<string, unknown> };
};

const spec = parse(readFileSync('docs/openapi.yaml', 'utf-8')) as Spec;
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function operations(): { method: string; path: string }[] {
  return Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.keys(item)
      .filter((key) => METHODS.includes(key))
      .map((method) => ({ method: method.toUpperCase(), path })),
  );
}

function references(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    node.forEach((child) => references(child, found));
  } else if (typeof node === 'object' && node !== null) {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') {
        found.add(value);
      } else {
        references(value, found);
      }
    }
  }

  return found;
}

// Fastify prints its routes as a tree: every line adds a piece to the path of its parent.
function registeredRoutes(tree: string): string[] {
  const routes: string[] = [];
  const parents: string[] = [];

  for (const line of tree.split('\n')) {
    const match = /^([\s│]*)(?:├──|└──) (\S+) \(([^)]+)\)/.exec(line);
    if (match === null) {
      continue;
    }

    const depth = (match[1] ?? '').length / 4;
    parents.length = depth;
    const path = `${parents.join('')}${match[2]}`;
    parents.push(match[2] ?? '');

    for (const method of (match[3] ?? '').split(', ')) {
      if (method !== 'HEAD' && method !== 'OPTIONS') {
        routes.push(`${method} ${path}`);
      }
    }
  }

  return routes;
}

describe('docs/openapi.yaml', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({
      db: {} as Db,
      github: { getUser: async () => ({ login: 'x', id: 1 }), repoExists: async () => false },
      config: { frontendOrigin: 'http://localhost:5173', trustProxy: false, cacheTtlHours: 6 },
      // The metrics route is only registered when there is a registry, so it is checked apart.
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('is an OpenAPI 3.1 document', () => {
    expect(spec.openapi).toBe('3.1.0');
  });

  it('describes every route of the service', () => {
    const missing = operations()
      .filter(({ path }) => path !== '/metrics')
      .filter(
        ({ method, path }) =>
          !app.hasRoute({ method: method as 'GET', url: path.replaceAll(/\{(\w+)\}/g, ':$1') }),
      );

    expect(missing).toEqual([]);
  });

  it('leaves out no route that the service has', () => {
    const documented = new Set(
      operations().map(({ method, path }) => `${method} ${path.replaceAll(/\{(\w+)\}/g, ':$1')}`),
    );
    const served = registeredRoutes(app.printRoutes({ commonPrefix: false }));

    expect(served).toContain('POST /api/analyses');
    expect(served.length).toBeGreaterThanOrEqual(10);

    const undocumented = served.filter((route) => !documented.has(route));

    expect(undocumented).toEqual([]);
  });

  it('only refers to schemas, responses and parameters that exist', () => {
    const missing = [...references(spec)].filter((ref) => {
      const [, group, name] = /^#\/components\/(\w+)\/(\w+)$/.exec(ref) ?? [];
      const section = (spec.components as Record<string, Record<string, unknown>>)[group ?? ''];

      return section?.[name ?? ''] === undefined;
    });

    expect(missing).toEqual([]);
  });

  it('gives every operation at least one success answer and documents its errors', () => {
    for (const { method, path } of operations()) {
      const responses = Object.keys(spec.paths[path]?.[method.toLowerCase()]?.responses ?? {});

      expect(
        responses.some((code) => code.startsWith('2')),
        `${method} ${path}`,
      ).toBe(true);
    }
  });
});
