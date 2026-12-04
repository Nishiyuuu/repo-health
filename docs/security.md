# Security

What the service protects, what it does about it, and where each claim is tested. The service
reads public GitHub data only and has no accounts, so the main risks are abuse of the API, leaks
of the one server token, and wrong or unauthorised deletion of data.

## Threats and answers

| Threat                                                    | What the service does                                                                                                                                                                         | Where it is checked                                            |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| The GitHub token leaks through an error or a log          | The token is read from the environment only, sent in one header, and removed from every error message before it is thrown. It is never returned by the API or sent to the browser.            | `test/security.test.ts`, `test/request.test.ts`                |
| The server is used to call other hosts (SSRF)             | The client builds every URL from the configured API origin and refuses any other host. Redirects are followed by hand, at most 3 times, and only inside the same origin.                      | `test/contract/github.contract.test.ts`, `test/client.test.ts` |
| A crafted username or path reaches GitHub or the database | Logins and repository names are checked against GitHub's own patterns before any use. All SQL uses parameters. The only dynamic part of a query is the schema name in test helpers.           | `test/login.test.ts`, `test/security.test.ts`                  |
| Someone starts thousands of analyses                      | 10 analyses per hour and address, one running analysis per account, a refresh at most once in 10 minutes per account, a request body of at most 2 KB.                                         | `test/limits.test.ts`, `test/api/analyses.test.ts`             |
| GitHub's request budget runs out                          | A guard checks the budget before every request and pauses new work until the reset time. The state is shared between the API and the worker and shown on `GET /api/status`.                   | `test/guard.test.ts`, `test/rate-limit-state.test.ts`          |
| Someone deletes the data of an account they do not own    | Deletion needs a code, and a public repository named after the code must exist under the account on GitHub. Only a hash of the code is stored, and a code works for 30 minutes.               | `test/api/deletion.test.ts`, `e2e/analysis.e2e.ts`             |
| Script injection into the page                            | The page is plain React with no raw HTML. The Content Security Policy allows only the own origin, no inline script and no framing. `X-Content-Type-Options` and a no-referrer policy are set. | `test/api/static.test.ts`, `e2e/analysis.e2e.ts`               |
| Another website calls the API from a browser              | CORS allows one configured origin and the methods GET, POST and DELETE.                                                                                                                       | `test/api/app.test.ts`                                         |
| A stack trace or internal detail reaches a client         | Every unexpected error becomes a generic 500 with the same body shape. The details go to the log without the token.                                                                           | `test/security.test.ts`                                        |
| A vulnerable dependency                                   | `npm audit` for both packages runs in CI, and Dependabot proposes updates for npm, GitHub Actions and Docker every week.                                                                      | `.github/workflows/ci.yml`, `.github/dependabot.yml`           |
| A secret is committed                                     | `.env` is ignored and `.env.example` holds no values. Gitleaks scans the full history in CI on every push.                                                                                    | `.github/workflows/ci.yml`, `.gitignore`                       |
| The container runs as root                                | The image runs as the unprivileged `node` user and holds only production dependencies and built files.                                                                                        | `Dockerfile`                                                   |

## Things that are deliberately open

- `GET /metrics` has no authentication. It holds counters only (request outcomes, queue results,
  the remaining GitHub budget). Expose it inside a private network or put the reverse proxy in
  front of it, and do not publish it.
- The API has no accounts. Anything it shows is public GitHub data that anyone can open.
- `X-Forwarded-For` is trusted only when `TRUST_PROXY=true`. Turn it on behind a proxy that you
  control, because otherwise every visitor shares the address of the proxy and the per-address
  limits stop working.

## Checklist before a release

Run it from a clean checkout. Each line is one command.

| Check                                        | Command                                                                                 | Expected                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------ |
| No secret files are tracked                  | `git ls-files \| grep -Ei '(^\|/)\.env($\|\.)\|\.pem$\|\.key$\|id_rsa'`                 | only `.env.example`      |
| `.env.example` holds no real value           | `cat .env.example`                                                                      | empty values, local URLs |
| No token or key in the history               | `git log -p --all \| grep -E 'ghp_\|github_pat_\|gho_\|AKIA\|BEGIN [A-Z ]*PRIVATE KEY'` | no output                |
| The history has one author and no tool marks | `git log --format='%an <%ae>%n%b' \| sort -u`                                           | the owner only           |
| Dependencies have no known high issue        | `npm audit --audit-level=high && npm audit --audit-level=high --prefix web`             | no vulnerabilities       |
| All tests and the browser flow pass          | `npm run check && npm run check:web && npm run e2e`                                     | all green                |
| The image builds and starts as a normal user | `docker build -t repo-health . && docker run --rm repo-health id -u`                    | `1000`, not `0`          |

The history check was run on 4 December 2026 against every commit of `main`. It found no token,
key or private URL. The only credentials in it are the throw-away values of the local database
in `docker-compose.yml` and in test fixtures.

## If a token leaks

1. Revoke it in the GitHub settings. It has no scopes, so the damage is limited to a lower rate
   limit for that token.
2. Create a new token without scopes and put it in the environment of the API and the worker.
3. Restart both. Nothing else holds the old value.
