-- One-time tokens that an owner has to publish as a repository name to prove that the
-- account is theirs before its data is deleted. Only a hash of the token is stored.
CREATE TABLE deletion_challenges (
  token_hash  TEXT PRIMARY KEY,
  account_id  BIGINT NOT NULL REFERENCES github_accounts(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX deletion_challenges_account_idx ON deletion_challenges (account_id);
