# 0002. Run one worker process, one job at a time

## Problem

The GitHub API gives 60 requests per hour without a token and 5000 with one, and it punishes
bursts. More workers do not make an analysis faster once the budget is the limit. They only use
the budget faster.

## Decision

Production runs one worker process, and that process runs one job at a time. The API process
does no analysis work. The queue itself is safe for several workers (see 0001) and the shared
budget state (see 0005) is written by every process, so more workers can be added when the
budget is larger. Until then one worker is the simplest thing that respects the limits.

## Consequences

- Two analyses started together are served one after another. The progress page says when a job
  is still waiting for a worker.
- A worker that crashes loses at most the job it was running, which comes back after the stale
  timeout.
- If the service ever needs more throughput, the first step is a higher GitHub limit (a GitHub
  App instead of one token), and only then more workers.

## Left out

- **A worker pool inside the process.** It adds concurrency bugs to a part that is limited by an
  outside budget anyway.
