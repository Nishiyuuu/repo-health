import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, databaseUrl, type TestDb } from '../helpers/db.js';
import { Metrics } from '../../src/metrics.js';
import { FRONTEND, makeApp } from './helpers.js';

describe.skipIf(databaseUrl === undefined)('API basics', () => {
  let testDb: TestDb;
  let app: FastifyInstance;

  beforeAll(async () => {
    testDb = await createTestDb();
    app = (await makeApp(testDb.db)).app;
  });

  afterAll(async () => {
    await app.close();
    await testDb.drop();
  });

  it('answers the health check when the database works', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('serves the methodology', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/methodology' });

    expect(response.statusCode).toBe(200);
    expect(response.json().version).toBe('v1');
    expect(response.json().rules.length).toBe(15);
  });

  it('answers an unknown path with the standard error body', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/nothing' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  });

  it('sets security headers', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('allows only the frontend origin through CORS', async () => {
    const allowed = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: FRONTEND },
    });
    const other = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://evil.example' },
    });

    expect(allowed.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects a body that is too large', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/analyses',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ login: 'a'.repeat(5000) }),
    });

    expect(response.statusCode).toBe(413);
    expect(response.json().error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('hides /metrics when no registry is configured', async () => {
    expect((await app.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(404);
  });

  it('prints metrics in the text format when a registry is configured', async () => {
    const metrics = new Metrics();
    metrics.increment('github_requests_total', { outcome: 'ok' });
    const { app: withMetrics } = await makeApp(testDb.db, { metrics });

    const response = await withMetrics.inject({ method: 'GET', url: '/metrics' });
    await withMetrics.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain('github_requests_total{outcome="ok"} 1');
  });
});
