# 0009. Let the API serve the built web app

## Problem

The service has a React front end and a Fastify API. Hosting them apart means two deployments,
CORS in production, and two places to get a security header wrong.

## Decision

The Docker image builds the web app and the API serves it with `@fastify/static`. Files under
`/assets` have content-hashed names and are cached as immutable. Everything else is sent with
`no-cache`. A request for a path that is not an API path, not `/health`, not `/metrics` and has
no file extension gets `index.html`, so a link such as `/a/<id>` works when opened directly.
When the web app is served, the Content Security Policy allows only the own origin, no inline
script or style and no framing. In development the Vite server serves the page and proxies
`/api` to the API.

## Consequences

- One container and one origin, so CORS is not needed in production and the policy can be strict.
- The API image grows by the size of the built app, which is small.
- A static host or a CDN could still be put in front later, because the app only talks to `/api`.

## Left out

- **A separate static host.** It is faster for assets, and it is a second thing to deploy and to
  keep in step. It can be added when there is a reason.
- **Server-side rendering.** The pages are data-driven and personal to a request, and a result
  does not need to be indexed.
