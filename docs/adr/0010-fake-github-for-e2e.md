# 0010. Test the whole flow against a fake GitHub

## Problem

The most valuable test is a person's path through the service in a browser. It must not depend
on the real GitHub, whose answers change and whose limits are small and shared with the
developer.

## Decision

`GITHUB_API_URL` replaces the API origin. For end-to-end tests a small HTTP server
(`e2e/fake-github.ts`) answers the few endpoints that the service calls, with a fixed user, a
repository that has tests and CI, a bare one and a fork. It also has a control route that lets a
test create the repository that proves ownership. `e2e/stack.ts` empties the e2e database, starts
the fake, the API (which serves the built web app) and the worker, and Playwright drives
Chromium through the real pages.

The setting is meant for tests. The client still refuses any host other than the configured one,
so the setting does not open a way to call other hosts.

## Consequences

- The run is deterministic, takes about 20 seconds and needs no token.
- It exercises the pieces together: migrations, queue, worker, API, static serving, the security
  headers and the front end. It found a real defect in the first run (a relative `WEB_DIR` made the
  server fail to start).
- The fake has to be kept in step with what the client sends. The contract tests, which use answers
  shaped like GitHub's, guard the other side of that.

## Left out

- **Running against the real GitHub.** The answers would change and the budget would be spent.
- **Mocking `fetch` in the browser.** It would skip the server, which is half of what is wrong
  when something breaks.
