# Repo Health

[![CI](https://github.com/Nishiyuuu/repo-health/actions/workflows/ci.yml/badge.svg)](https://github.com/Nishiyuuu/repo-health/actions/workflows/ci.yml)

A service that scores the public repositories of a GitHub account and explains every point. Enter
a username and get a profile score from 0 to 100, scores in five categories, a list of fixes
(the ones that gain the most points for the least effort come first) and a view of every
repository: which rule gave how many points, on what evidence, and what to change.

![Result for an account](docs/screenshots/result.png)

[Polska wersja](README.pl.md)

**[Live demo](https://nishiyuuu.github.io/repo-health/)**: the real pages and the real scoring rules in your browser tab, on a made-up account (see [web/demo](web/demo/README.md)).

## What it checks

The score never reads code. It is based on the file tree and the repository metadata, so it can
be checked and repeated. The method and the limits of every rule are in the app on the "How it
scores" page and in `GET /api/methodology`.

| Category      | Points | Rules                                                                                                 |
| ------------- | ------ | ----------------------------------------------------------------------------------------------------- |
| Documentation | 25     | README, its content, license, description and topics, community files (CONTRIBUTING, CODE_OF_CONDUCT) |
| CI            | 20     | a GitHub Actions workflow, the result of the last run on the default branch                           |
| Tests         | 20     | a test folder or test files, tests running in CI                                                      |
| Activity      | 20     | how recent the last push is, how regular the commits were in the last 26 weeks                        |
| Hygiene       | 15     | `.gitignore`, a lock file, no `node_modules` or `dist` in git, no suspicious files                    |

Principles:

- A rule that does not apply to a repository (for example tests in a repository of documents) is
  skipped and its weight is shared by the other rules. The score is still out of 100.
- The profile score is a weighted average: a larger code repository counts more (weight 1 to 3).
- Forks and archived repositories are left out by default.
- Every result carries the version of the rules. The history only compares results of one version.

## How it works

```mermaid
flowchart LR
    B[Browser<br/>React] -->|HTTP, SSE| A[API<br/>Fastify]
    A -->|job| P[(PostgreSQL<br/>queue, results, cache)]
    W[Worker] -->|takes jobs| P
    W -->|requests with ETag and a budget| G[api.github.com]
    A -->|account check| G
```

1. `POST /api/analyses` checks that the account exists and stores a request. If a fresh result
   already exists, it is returned at once.
2. The worker takes jobs from the Postgres queue: the list of repositories, then one job per
   repository, then the final summary. When the GitHub budget runs out, jobs wait until it resets.
3. The browser follows progress over Server-Sent Events and shows the result when it is done.

The reasons for the main decisions are in [docs/adr](docs/adr/README.md).

## Running it

You need Docker.

```bash
cp .env.example .env          # optionally set GITHUB_TOKEN (a token without scopes)
docker compose up --build
```

The app is at http://localhost:3000. Without a token GitHub allows 60 requests per hour, with a
token 5000. The service shows when it is waiting for the limit to reset.

### Working on the code

You need Node.js 24 and Postgres (the easiest way is `docker compose up db`).

```bash
npm ci && npm ci --prefix web
export DATABASE_URL=postgres://repohealth:repohealth@localhost:5432/repohealth

npm run dev                # API on port 3000, migrations run on start
npm run dev:worker         # the worker, in a second terminal
npm --prefix web run dev   # the web app on http://localhost:5173, /api goes to the API
```

### Tests and quality checks

| Command                            | What it does                                                           |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `npm run check`                    | format, lint, types and server tests (needs `DATABASE_URL`)            |
| `npm run check:web`                | the same for the web app, with accessibility checks (axe-core)         |
| `npm run test:coverage`            | tests with coverage thresholds (90% for scoring and the GitHub client) |
| `npm run build:web && npm run e2e` | browser test: real API, worker and Postgres, with a fake GitHub        |

Database tests create their own schema in the database from `DATABASE_URL` and are skipped
without it. The browser test uses a separate database whose name ends with `_e2e`.

## Configuration

| Variable               | Meaning                                                          | Default                 |
| ---------------------- | ---------------------------------------------------------------- | ----------------------- |
| `DATABASE_URL`         | Postgres address (required)                                      |                         |
| `GITHUB_TOKEN`         | GitHub token without scopes                                      | none (60 requests/h)    |
| `PORT`                 | API port                                                         | `3000`                  |
| `CACHE_TTL_HOURS`      | how long a result counts as fresh and is reused                  | `6`                     |
| `RATE_LIMIT_THRESHOLD` | below this many remaining requests the service pauses new jobs   | `50`                    |
| `FRONTEND_ORIGIN`      | the page that is allowed to call the API (CORS)                  | `http://localhost:5173` |
| `TRUST_PROXY`          | `true` only behind a proxy you trust, to read the client address | `false`                 |
| `WEB_DIR`              | folder with the built web app (set in the Docker image)          | none                    |

## API

Described in OpenAPI 3.1: [docs/openapi.yaml](docs/openapi.yaml). A test checks that the
description matches the registered routes.

| Method and path                           | Description                                             |
| ----------------------------------------- | ------------------------------------------------------- |
| `POST /api/analyses`                      | start an analysis (or reuse a fresh result)             |
| `GET /api/analyses/:id`                   | status, score, categories, list of fixes                |
| `GET /api/analyses/:id/events`            | live progress (Server-Sent Events)                      |
| `GET /api/analyses/:id/repos`             | repositories with scores, filters and sorting           |
| `GET /api/analyses/:id/repos/:repoId`     | every rule of one repository with evidence and advice   |
| `GET /api/accounts/:login/history`        | the history of scores of an account                     |
| `POST /api/accounts/:login/deletion`      | a code for deleting the data of an account              |
| `DELETE /api/accounts/:login`             | delete the data once ownership of the account is proven |
| `GET /api/methodology`, `GET /api/status` | the rules and weights, the state of the GitHub limit    |

## Privacy, security, limits

- The service reads public data through the official GitHub API only. It stores no e-mail
  addresses and no file contents. The owner of an account can delete everything stored about it by
  proving ownership with a public repository of a given name. GitHub's rules and the stored data:
  [docs/legal.md](docs/legal.md).
- Threats, defences and the checklist before a release: [docs/security.md](docs/security.md).
- The score is a heuristic, not a verdict. It does not measure code quality, only what can be seen
  from outside. For a repository with a huge file tree GitHub returns a shortened list, and the
  service marks that on the result.
- By default up to 30 of the most recently pushed repositories of an account are analysed.

## Layout

```
src/api        HTTP routes, errors, serving the web app
src/analysis   requests and pipeline jobs (list, repository, summary)
src/scoring    rules, weights, profile score, fixes, the method description
src/github     GitHub client: limits, ETag, redirects, errors
src/queue      the queue in Postgres
src/worker     the worker loop, retries, recovery of jobs
src/db         database access and migrations (the migrations folder)
web            the React app (Vite)
e2e            the browser test and the fake GitHub
docs           ADRs, OpenAPI, security, GitHub rules
```

## License

MIT, see [LICENSE](LICENSE).
