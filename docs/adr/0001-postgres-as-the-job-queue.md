# 0001. Use Postgres as the job queue

## Problem

An analysis takes from a few seconds to many minutes, because every repository needs several
GitHub requests and GitHub limits how many can be sent. It cannot run inside an HTTP request.
It needs a queue, retries, and the ability to wait until a limit resets.

## Decision

Jobs are rows in a `jobs` table. A worker takes the next due job with
`SELECT ... FOR UPDATE SKIP LOCKED` inside an `UPDATE ... RETURNING`. A job has a state
(`queued`, `running`, `done`, `failed`), a `run_after` time, an attempt counter and a
`locked_at` time. A job that is waiting for the GitHub limit is put back with a later
`run_after` and its attempt is not counted. A job that stays `running` for more than five
minutes is given back to the queue, which covers a worker that was killed.

An analysis is three kinds of job: `list_repos`, then one `analyze_repo` per repository, then
`finalize`.

## Consequences

- There is one datastore to run, back up and test. A job and the data it writes can be saved in
  one transaction.
- Tests of the queue run against a real Postgres and cover claiming, retries and recovery.
- Throughput is limited by Postgres, which is far above what the GitHub budget allows here.
- There is no push to workers. The worker polls, which costs a small delay and a little load.

## Left out

- **Redis with BullMQ or similar.** A second service for a workload of a few jobs per second
  would add moving parts and a second failure mode without any gain.
- **An in-memory queue.** Jobs would be lost on every restart and could not be shared.
- **LISTEN/NOTIFY.** It would remove the polling delay, but the delay is not a problem here
  and polling is simpler to reason about and to test.
