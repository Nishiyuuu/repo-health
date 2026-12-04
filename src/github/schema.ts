import * as z from 'zod';

export const RepoSchema = z.object({
  name: z.string(),
  full_name: z.string(),
  fork: z.boolean(),
  archived: z.boolean(),
  default_branch: z.string(),
  pushed_at: z.string().nullable(),
  description: z.string().nullable(),
  topics: z.array(z.string()),
  language: z.string().nullable(),
  size: z.number(),
});

export type Repo = z.infer<typeof RepoSchema>;

export const ReposSchema = z.array(RepoSchema);

export const UserSchema = z.object({
  login: z.string(),
  id: z.number(),
});

export type User = z.infer<typeof UserSchema>;

export const RepoRefSchema = z.object({ full_name: z.string() });

export const TreeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(
    z.object({
      path: z.string(),
      type: z.string(),
      sha: z.string().optional(),
      size: z.number().optional(),
    }),
  ),
});

export type Tree = z.infer<typeof TreeSchema>;

export const WorkflowRunsSchema = z.object({
  workflow_runs: z.array(
    z.object({
      status: z.string().nullable(),
      conclusion: z.string().nullable(),
      head_branch: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
});

export type WorkflowRun = z.infer<typeof WorkflowRunsSchema>['workflow_runs'][number];

export const FileContentSchema = z.object({
  type: z.literal('file'),
  encoding: z.string(),
  content: z.string(),
});

export const CommitsSchema = z.array(
  z.object({
    commit: z.object({
      committer: z.object({ date: z.string() }).nullable(),
    }),
  }),
);
