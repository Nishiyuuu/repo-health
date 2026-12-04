# 0007. Use a Postgres service in CI, not Testcontainers

## Problem

Much of the behaviour is in SQL: the queue, the cache, the deletion and its cascades, the
migrations. Mocking the database would test the mock. The tests need a real Postgres, both on a
laptop and in CI.

## Decision

Tests read `DATABASE_URL`. Each test file creates its own schema, runs the migrations in it and
drops it afterwards, so files can run in parallel against one database. Locally the database
comes from `docker-compose.yml`. In GitHub Actions it is a `postgres:16` service container, with
a health check. When `DATABASE_URL` is not set, the tests that need it are skipped, and the
rest still run.

The end-to-end run uses a separate database whose name has to end with `_e2e`. The runner
refuses to empty any other one.

## Consequences

- One mechanism for local and CI runs, with no Docker-in-Docker and no extra library.
- The same version of Postgres as production.
- A test that leaves rows behind can disturb a test in the same schema, so assertions are scoped
  to the rows the test created.

## Left out

- **Testcontainers.** It starts a container per run from inside the tests. It is a good tool
  when there is no service to point at, but here it would only add a dependency and start-up
  time to what a service container already does.
- **pg-mem or SQLite.** They do not behave like Postgres on locking, `SKIP LOCKED` and JSON.
