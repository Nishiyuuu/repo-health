export type RepoType = 'code' | 'docs' | 'config';

export type Category = 'documentation' | 'ci' | 'tests' | 'activity' | 'hygiene';

export type FileEntry = {
  path: string;
  size?: number;
};

export type LatestRun = {
  status: string | null;
  conclusion: string | null;
};

// Everything the rules may look at. The rules never touch the network or the database.
export type RepoSnapshot = {
  fullName: string;
  isFork: boolean;
  isArchived: boolean;
  defaultBranch: string;
  pushedAt: Date | null;
  description: string | null;
  topics: string[];
  repoType: RepoType;
  codeFileCount: number;
  treeTruncated: boolean;
  files: FileEntry[];
  // undefined: we did not ask GitHub. null: GitHub says there are no runs.
  latestRun?: LatestRun | null;
  // Text of the workflow files, only when it was fetched.
  workflowTexts?: string[];
  // Number of different weeks with commits in the last 26 weeks, only when it was fetched.
  activeWeeks?: number;
  now: Date;
};

export type RuleOutcome = {
  applicable: boolean;
  points: number;
  evidence: string;
  advice: string | null;
};

export type Rule = {
  id: string;
  title: string;
  category: Category;
  maxPoints: number;
  // How hard the fix is, 1 (minutes) to 3 (a real piece of work).
  effort: 1 | 2 | 3;
  // How the rule decides, shown on the methodology page.
  method: string;
  limitation: string;
  evaluate(repo: RepoSnapshot): RuleOutcome;
};

export type RuleResult = {
  ruleId: string;
  applicable: boolean;
  points: number;
  maxPoints: number;
  evidence: string;
  advice: string | null;
};

export type RepoScore = {
  score: number | null;
  results: RuleResult[];
};
