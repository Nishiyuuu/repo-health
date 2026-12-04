import * as z from 'zod';

export const STATUSES = ['queued', 'running', 'waiting_rate_limit', 'done', 'failed'] as const;
export type Status = (typeof STATUSES)[number];

const StatusSchema = z.enum(STATUSES);

const CategorySchema = z.enum(['documentation', 'ci', 'tests', 'activity', 'hygiene']);
export type Category = z.infer<typeof CategorySchema>;

const FixSchema = z.object({
  ruleId: z.string(),
  title: z.string(),
  advice: z.string(),
  repos: z.array(z.string()),
  gain: z.number(),
  effort: z.number(),
  priority: z.number(),
});

export const SummarySchema = z.object({
  id: z.string(),
  login: z.string().nullable(),
  status: StatusSchema,
  rulesetVersion: z.string(),
  stale: z.boolean(),
  includeForks: z.boolean(),
  profileScore: z.number().nullable(),
  reposTotal: z.number().nullable(),
  reposAnalyzed: z.number().nullable(),
  resumeAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  progress: z.object({ finished: z.number(), planned: z.number().nullable() }),
  skipped: z.record(z.string(), z.number()),
  categories: z.array(z.object({ category: CategorySchema, score: z.number().nullable() })),
  fixes: z.array(FixSchema),
});
export type Summary = z.infer<typeof SummarySchema>;
export type Fix = z.infer<typeof FixSchema>;

const RepoViewSchema = z.object({
  id: z.number(),
  fullName: z.string(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  topics: z.array(z.string()),
  isFork: z.boolean(),
  isArchived: z.boolean(),
  pushedAt: z.string().nullable(),
  repoType: z.enum(['code', 'docs', 'config']).nullable(),
  treeTruncated: z.boolean(),
  score: z.number().nullable(),
  skippedReason: z.string().nullable(),
});
export type RepoView = z.infer<typeof RepoViewSchema>;

export const ReposSchema = z.object({ repos: z.array(RepoViewSchema) });

export const RepoDetailSchema = RepoViewSchema.extend({
  rules: z.array(
    z.object({
      ruleId: z.string(),
      title: z.string(),
      category: CategorySchema.nullable(),
      effort: z.number().nullable(),
      applicable: z.boolean(),
      points: z.number(),
      maxPoints: z.number(),
      evidence: z.string(),
      advice: z.string().nullable(),
    }),
  ),
});
export type RepoDetail = z.infer<typeof RepoDetailSchema>;

export const MethodologySchema = z.object({
  version: z.string(),
  categories: z.array(z.object({ category: CategorySchema, points: z.number() })),
  rules: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      category: CategorySchema,
      maxPoints: z.number(),
      effort: z.number(),
      method: z.string(),
      limitation: z.string(),
    }),
  ),
  principles: z.array(z.string()),
  limitations: z.array(z.string()),
});
export type Methodology = z.infer<typeof MethodologySchema>;

export const StartSchema = z.object({
  id: z.string(),
  login: z.string(),
  status: StatusSchema,
  reuse: z.enum(['none', 'active', 'cached']),
});

export const ProgressEventSchema = z.object({
  status: StatusSchema,
  progress: z.object({ finished: z.number(), planned: z.number().nullable() }),
  profileScore: z.number().nullable(),
  resumeAt: z.string().nullable(),
  errorCode: z.string().nullable(),
});
export type ProgressEvent = z.infer<typeof ProgressEventSchema>;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const ErrorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

async function call<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'The server did not answer. Check your connection and try again.',
    );
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = ErrorBodySchema.safeParse(body);

    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiError(response.status, code, message, details);
    }

    throw new ApiError(response.status, 'UNKNOWN', 'Something went wrong. Try again in a moment.');
  }

  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    throw new ApiError(
      response.status,
      'BAD_RESPONSE',
      'The server sent an answer this page does not understand.',
    );
  }

  return parsed.data;
}

export function startAnalysis(
  login: string,
  options: { includeForks?: boolean; refresh?: boolean } = {},
) {
  return call('/api/analyses', StartSchema, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login, ...options }),
  });
}

export const getSummary = (id: string) =>
  call(`/api/analyses/${encodeURIComponent(id)}`, SummarySchema);

export const getRepos = (id: string) =>
  call(`/api/analyses/${encodeURIComponent(id)}/repos?show=all&sort=score&order=desc`, ReposSchema);

export const getRepo = (id: string, repoId: string) =>
  call(
    `/api/analyses/${encodeURIComponent(id)}/repos/${encodeURIComponent(repoId)}`,
    RepoDetailSchema,
  );

export const ServiceStatusSchema = z.object({
  github: z.object({ paused: z.boolean(), resumeAt: z.string().nullable() }),
});

export const getServiceStatus = () => call('/api/status', ServiceStatusSchema);

export const HistorySchema = z.object({
  login: z.string(),
  entries: z.array(
    z.object({
      id: z.string(),
      rulesetVersion: z.string(),
      stale: z.boolean(),
      includeForks: z.boolean(),
      profileScore: z.number().nullable(),
      reposAnalyzed: z.number().nullable(),
      finishedAt: z.string().nullable(),
    }),
  ),
});
export type History = z.infer<typeof HistorySchema>;

export const getHistory = (login: string) =>
  call(`/api/accounts/${encodeURIComponent(login)}/history`, HistorySchema);

export const DeletionChallengeSchema = z.object({
  token: z.string(),
  repoName: z.string(),
  expiresAt: z.string(),
});

export type DeletionChallenge = z.infer<typeof DeletionChallengeSchema>;

export const DeletionResultSchema = z.object({ deleted: z.literal(true), analyses: z.number() });

export const startDeletion = (login: string) =>
  call(`/api/accounts/${encodeURIComponent(login)}/deletion`, DeletionChallengeSchema, {
    method: 'POST',
  });

export const confirmDeletion = (login: string, token: string) =>
  call(`/api/accounts/${encodeURIComponent(login)}`, DeletionResultSchema, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  });

export const getMethodology = () => call('/api/methodology', MethodologySchema);
