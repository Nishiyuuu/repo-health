import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config.js';

const BASE = { DATABASE_URL: 'postgres://u:p@localhost:5432/db' };

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig(BASE);

    expect(config).toEqual({
      databaseUrl: BASE.DATABASE_URL,
      githubToken: undefined,
      port: 3000,
      cacheTtlHours: 6,
      rateLimitThreshold: 50,
      frontendOrigin: 'http://localhost:5173',
      trustProxy: false,
      webDir: undefined,
      githubApiUrl: undefined,
    });
  });

  it('reads values from the environment', () => {
    const config = loadConfig({
      ...BASE,
      GITHUB_TOKEN: 'abc',
      PORT: '8080',
      CACHE_TTL_HOURS: '1.5',
      RATE_LIMIT_THRESHOLD: '10',
    });

    expect(config.githubToken).toBe('abc');
    expect(config.port).toBe(8080);
    expect(config.cacheTtlHours).toBe(1.5);
    expect(config.rateLimitThreshold).toBe(10);
  });

  it('reads the frontend origin and proxy setting', () => {
    const config = loadConfig({
      ...BASE,
      FRONTEND_ORIGIN: 'https://repo-health.example',
      TRUST_PROXY: 'true',
    });

    expect(config.frontendOrigin).toBe('https://repo-health.example');
    expect(config.trustProxy).toBe(true);
  });

  it('reads the folder of the built web app, and treats an empty one as unset', () => {
    expect(loadConfig({ ...BASE, WEB_DIR: '/app/web/dist' }).webDir).toBe('/app/web/dist');
    expect(loadConfig({ ...BASE, WEB_DIR: '' }).webDir).toBeUndefined();
    expect(loadConfig({ ...BASE, WEB_DIR: 'web/dist' }).webDir).toBe(resolve('web/dist'));
  });

  it('reads the address of a stand-in for GitHub, and treats an empty one as unset', () => {
    expect(loadConfig({ ...BASE, GITHUB_API_URL: 'http://127.0.0.1:4010' }).githubApiUrl).toBe(
      'http://127.0.0.1:4010',
    );
    expect(loadConfig({ ...BASE, GITHUB_API_URL: '' }).githubApiUrl).toBeUndefined();
    expect(() => loadConfig({ ...BASE, GITHUB_API_URL: 'not a url' })).toThrow('GITHUB_API_URL');
  });

  it('rejects a proxy setting that is not true or false', () => {
    expect(() => loadConfig({ ...BASE, TRUST_PROXY: 'yes' })).toThrow('TRUST_PROXY');
  });

  it('treats an empty token as no token', () => {
    expect(loadConfig({ ...BASE, GITHUB_TOKEN: '  ' }).githubToken).toBeUndefined();
  });

  it('fails without a database url', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL');
  });

  it.each(['0', '70000', 'abc'])('rejects port %s', (port) => {
    expect(() => loadConfig({ ...BASE, PORT: port })).toThrow('PORT');
  });

  it('does not put secret values into the error message', () => {
    expect(() => loadConfig({ ...BASE, GITHUB_TOKEN: 'ghp_secret', PORT: 'x' })).not.toThrow(
      /ghp_secret/,
    );
  });
});
