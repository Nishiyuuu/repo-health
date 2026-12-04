import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/api/app.js';
import type { Db } from '../../src/db/pool.js';

const NO_GITHUB = {
  getUser: async () => ({ login: 'x', id: 1 }),
  repoExists: async () => false,
};

const INDEX = '<!doctype html><title>Repo Health</title><div id="root"></div>';

describe('serving the web app', () => {
  let dir: string;
  let app: FastifyInstance;
  let plain: FastifyInstance;

  // These routes never touch the database, so a stand-in is enough.
  const db = {} as Db;
  const config = { frontendOrigin: 'http://localhost:5173', trustProxy: false, cacheTtlHours: 6 };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'repo-health-web-'));
    await mkdir(join(dir, 'assets'));
    await writeFile(join(dir, 'index.html'), INDEX);
    await writeFile(join(dir, 'assets', 'app-abc123.js'), 'console.log(1);');
    app = await buildApp({
      db,
      github: NO_GITHUB,
      config,
      webDir: dir,
    });
    plain = await buildApp({
      db,
      github: NO_GITHUB,
      config,
    });
  });

  afterAll(async () => {
    await app.close();
    await plain.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('serves the page at the root without caching it', async () => {
    const response = await app.inject({ method: 'GET', url: '/' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(INDEX);
    expect(response.headers['cache-control']).toBe('no-cache');
  });

  it('lets hashed assets be cached for a long time', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it.each(['/a/11111111-1111-4111-8111-111111111111', '/methodology', '/privacy?x=1'])(
    'falls back to the page for the web route %s',
    async (url) => {
      const response = await app.inject({ method: 'GET', url });

      expect(response.statusCode).toBe(200);
      expect(response.body).toBe(INDEX);
    },
  );

  it.each([
    '/api/nothing',
    '/api/analyses/x/y/z',
    '/assets/missing.js',
    '/favicon.ico',
    '/metrics',
  ])('keeps %s a real 404', async (url) => {
    const response = await app.inject({ method: 'GET', url });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('does not answer other methods with the page', async () => {
    const response = await app.inject({ method: 'POST', url: '/privacy' });

    expect(response.statusCode).toBe(404);
  });

  it('allows the page its own scripts, styles and fonts and nothing else', async () => {
    const response = await app.inject({ method: 'GET', url: '/' });
    const policy = String(response.headers['content-security-policy']);

    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("font-src 'self'");
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain('unsafe-inline');
  });

  it('serves no page and keeps the strict policy when no web folder is set', async () => {
    const response = await plain.inject({ method: 'GET', url: '/' });

    expect(response.statusCode).toBe(404);
    expect(String(response.headers['content-security-policy'])).not.toContain('script-src');
  });
});
