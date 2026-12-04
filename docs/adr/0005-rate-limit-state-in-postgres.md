# 0005. Share the GitHub budget between processes in Postgres

## Problem

The worker spends the GitHub budget and so knows how much is left. The API process answers new
requests and should tell a person right away that analyses are paused, instead of accepting a
request that will wait for an hour.

## Decision

The guard calls a hook whenever it sees new `X-RateLimit-*` headers. The hook writes the reading
to a one-row table `rate_limit_state`, at most every two seconds, except that a reading below
the threshold is always written. An update inside one window keeps the lower `remaining` and a
newer window replaces an older one, so a late write cannot raise the number again.
`GET /api/status` reads that row and answers only whether GitHub is paused and when work resumes.
The exact remaining budget is not exposed.

## Consequences

- The API and the worker agree without talking to each other, and the state survives a restart.
- The reading can be a few seconds old, which is fine for a notice on a web page.
- Several workers could write the same row. The rule above keeps the lowest value of a window,
  which is the safe one.

## Left out

- **An in-memory value with an HTTP call between the processes.** It would need an address,
  authentication and error handling for something a table does.
- **Exposing the exact number.** It helps nobody who uses the service and tells a visitor how
  much load is needed to exhaust it.
