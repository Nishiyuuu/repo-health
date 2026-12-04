# 0008. Keep `/metrics` without authentication, but private

## Problem

Prometheus-style counters are useful: GitHub request outcomes, job results, the last analysis
duration and the remaining budget. Scrapers usually expect a plain `GET /metrics`.

## Decision

`/metrics` has no authentication, and the documentation says it must not be published. It holds
counters only: no usernames, no repository names, no tokens. The deployment guide puts it behind
the reverse proxy or inside a private network. The route is not part of the public API
description.

## Consequences

- No credentials to manage for a scraper.
- The numbers show how busy the service is and how much of the GitHub budget is left, so they
  should not be public. That rule has to be followed by whoever deploys it, and it is written in
  `docs/security.md`.

## Left out

- **A bearer token on the route.** It protects against a mistake in the deployment only if the
  token is set, which makes it one more thing to forget. Network placement is the control that
  matters, and it is the same control that protects the database.
