-- The last known GitHub rate limit window, shared by the API and the worker processes.
CREATE TABLE rate_limit_state (
  resource    TEXT PRIMARY KEY,
  limit_total INT NOT NULL,
  remaining   INT NOT NULL,
  reset_at    TIMESTAMPTZ NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
