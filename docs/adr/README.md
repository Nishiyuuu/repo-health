# Architecture decisions

Short records of decisions that are not obvious from the code. Each one says what the problem
was, what was chosen, what it costs and what was left out. A record is not changed after the
fact: a new decision that replaces an old one gets its own file and the old one is marked.

| No.                                             | Decision                                              |
| ----------------------------------------------- | ----------------------------------------------------- |
| [0001](0001-postgres-as-the-job-queue.md)       | Use Postgres as the job queue                         |
| [0002](0002-one-worker-process.md)              | Run one worker process, one job at a time             |
| [0003](0003-scoring-as-pure-versioned-rules.md) | Score with pure rules and a version number            |
| [0004](0004-own-github-client.md)               | Write a small GitHub client with its own guards       |
| [0005](0005-rate-limit-state-in-postgres.md)    | Share the GitHub budget between processes in Postgres |
| [0006](0006-deletion-by-repository-proof.md)    | Prove ownership with a repository to delete data      |
| [0007](0007-postgres-service-in-ci.md)          | Use a Postgres service in CI, not Testcontainers      |
| [0008](0008-metrics-not-public.md)              | Keep `/metrics` without authentication, but private   |
| [0009](0009-api-serves-the-web-app.md)          | Let the API serve the built web app                   |
| [0010](0010-fake-github-for-e2e.md)             | Test the whole flow against a fake GitHub             |
