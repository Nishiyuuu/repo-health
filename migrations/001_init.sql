CREATE TABLE github_accounts (
  id          BIGSERIAL PRIMARY KEY,
  login       TEXT NOT NULL UNIQUE,
  github_id   BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ,
  CONSTRAINT github_accounts_login_lowercase CHECK (login = lower(login))
);

CREATE TABLE analyses (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       BIGINT NOT NULL REFERENCES github_accounts(id) ON DELETE CASCADE,
  ruleset_version  TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'queued'
                   CHECK (status IN ('queued', 'running', 'waiting_rate_limit', 'done', 'failed')),
  max_repos        INT NOT NULL DEFAULT 30,
  include_forks    BOOLEAN NOT NULL DEFAULT false,
  profile_score    NUMERIC(5,2),
  repos_total      INT,
  repos_analyzed   INT,
  resume_at        TIMESTAMPTZ,
  error_code       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at      TIMESTAMPTZ
);

CREATE INDEX analyses_account_created_idx ON analyses (account_id, created_at DESC);

CREATE TABLE repo_snapshots (
  id              BIGSERIAL PRIMARY KEY,
  analysis_id     UUID NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  full_name       TEXT NOT NULL,
  is_fork         BOOLEAN NOT NULL,
  is_archived     BOOLEAN NOT NULL,
  default_branch  TEXT NOT NULL,
  pushed_at       TIMESTAMPTZ,
  repo_type       TEXT NOT NULL CHECK (repo_type IN ('code', 'docs', 'config')),
  tree_truncated  BOOLEAN NOT NULL DEFAULT false,
  paths           JSONB NOT NULL,
  score           NUMERIC(5,2),
  skipped_reason  TEXT,
  UNIQUE (analysis_id, full_name)
);

CREATE TABLE rule_results (
  snapshot_id  BIGINT NOT NULL REFERENCES repo_snapshots(id) ON DELETE CASCADE,
  rule_id      TEXT NOT NULL,
  applicable   BOOLEAN NOT NULL,
  points       NUMERIC(5,2) NOT NULL,
  max_points   NUMERIC(5,2) NOT NULL,
  evidence     TEXT,
  advice       TEXT,
  PRIMARY KEY (snapshot_id, rule_id)
);

CREATE TABLE http_cache (
  cache_key   TEXT PRIMARY KEY,
  etag        TEXT NOT NULL,
  body        JSONB NOT NULL,
  fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE jobs (
  id           BIGSERIAL PRIMARY KEY,
  analysis_id  UUID NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('list_repos', 'analyze_repo', 'finalize')),
  payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
  state        TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'done', 'failed')),
  run_after    TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts     INT NOT NULL DEFAULT 0,
  locked_at    TIMESTAMPTZ,
  last_error   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX jobs_pick_idx ON jobs (state, run_after);
CREATE INDEX jobs_analysis_idx ON jobs (analysis_id);
