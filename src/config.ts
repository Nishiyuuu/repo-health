import { resolve } from 'node:path';
import * as z from 'zod';

const ConfigSchema = z.object({
  DATABASE_URL: z.string().min(1),
  GITHUB_TOKEN: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CACHE_TTL_HOURS: z.coerce.number().positive().default(6),
  RATE_LIMIT_THRESHOLD: z.coerce.number().int().min(0).default(50),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  WEB_DIR: z.string().optional(),
  GITHUB_API_URL: z.preprocess((value) => (value === '' ? undefined : value), z.url().optional()),
});

export type Config = {
  databaseUrl: string;
  githubToken: string | undefined;
  port: number;
  cacheTtlHours: number;
  rateLimitThreshold: number;
  frontendOrigin: string;
  trustProxy: boolean;
  webDir: string | undefined;
  // Only set when a stand-in for GitHub is used, for example in end-to-end tests.
  githubApiUrl: string | undefined;
};

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);

  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Invalid configuration: ${fields}`);
  }

  const values = parsed.data;
  const token = values.GITHUB_TOKEN?.trim();

  return {
    databaseUrl: values.DATABASE_URL,
    githubToken: token === undefined || token === '' ? undefined : token,
    port: values.PORT,
    cacheTtlHours: values.CACHE_TTL_HOURS,
    rateLimitThreshold: values.RATE_LIMIT_THRESHOLD,
    frontendOrigin: values.FRONTEND_ORIGIN,
    trustProxy: values.TRUST_PROXY === 'true',
    githubApiUrl: values.GITHUB_API_URL,
    webDir:
      values.WEB_DIR === undefined || values.WEB_DIR === '' ? undefined : resolve(values.WEB_DIR),
  };
}
