# 0004. Write a small GitHub client with its own guards

## Problem

The service depends on one outside API and has to follow its rules: do not exceed the limit,
do not repeat requests that have not changed, and do not hammer it when it is failing. It must
also never send the token anywhere else.

## Decision

A small client on top of `fetch`, about 750 lines in `src/github`. It has:

- typed errors (not found, rate limited, API error, network error, invalid input),
- a timeout of 10 seconds and up to two retries with growing delay, for network errors and 5xx
  answers only,
- conditional requests with `ETag` and a cache in Postgres, so an unchanged answer costs no
  budget (a `304` does not count against the limit),
- a guard that reads the `X-RateLimit-*` headers and refuses to send when the remaining budget
  is below a threshold,
- pagination through the `Link` header,
- one fixed origin. The client refuses any URL on another host, and follows redirects by hand,
  at most 3 times and only inside the same origin, because `fetch` would otherwise send the
  token to wherever a redirect points,
- validation of every answer with zod, so a changed answer shape fails with a clear error and
  not with a wrong score,
- removal of the token from every error message.

## Consequences

- The behaviour that matters is covered by unit tests with fixed answers, and by contract tests
  with msw that fail on any request that was not expected.
- The client does only what the service needs, so there is little to read and to keep up to date.
- Features such as GraphQL or webhooks are not available. They are not needed.

## Left out

- **Octokit.** It is a good library, but it hides exactly the parts this project is about
  (limits, conditional requests, redirects), and it follows redirects with the token attached
  unless it is configured carefully. Writing the small part that is needed is also a better
  demonstration of how the API works.
