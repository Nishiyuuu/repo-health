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
