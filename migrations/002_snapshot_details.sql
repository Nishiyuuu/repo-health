ALTER TABLE repo_snapshots
  ALTER COLUMN repo_type DROP NOT NULL,
  ALTER COLUMN paths SET DEFAULT '[]'::jsonb,
  ADD COLUMN description TEXT,
  ADD COLUMN language TEXT,
  ADD COLUMN topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN code_files INT NOT NULL DEFAULT 0,
  ADD COLUMN stars INT NOT NULL DEFAULT 0;

ALTER TABLE repo_snapshots
  ADD CONSTRAINT repo_snapshots_skipped_reason_check
  CHECK (skipped_reason IS NULL OR skipped_reason IN
    ('fork', 'archived', 'limit', 'not_found', 'empty', 'fetch_failed'));
