# Live demo

A build of the web app that needs no server, so it can be hosted on GitHub Pages:
<https://nishiyuuu.github.io/repo-health/>

It is the real set of pages. Only the server is replaced by a stand-in that runs in the page:

| In the real service                                    | In the demo                                                     |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| `fetch('/api/...')` to Fastify and PostgreSQL          | `backend.ts`, answering the same requests with the same shapes  |
| GitHub API: repository list, file trees, workflow runs | `fixtures.ts`: a made-up account of ten repositories            |
| Scoring rules (`src/scoring`)                          | the same files, bundled into the page and run on the fixtures   |
| Progress stream (Server-Sent Events)                   | a small `EventSource` stand-in that polls the stand-in backend  |
| History and deletion in PostgreSQL                     | memory of the page; one older analysis is created for each name |

So every score, line of evidence and fix in the demo is computed by the real rules. Only the
repositories are made up.

Things that differ from the real service:

- any username shows the same sample repositories under that name;
- the data lives in the page and is gone after a reload;
- deleting data does not ask for a repository on GitHub, because there is no GitHub account to check;
- the address uses `#` (hash routing), because GitHub Pages cannot serve other paths.

## Build

```bash
npm ci --prefix web
npm run build:demo        # output: web/dist-demo
python3 -m http.server -d web/dist-demo
```

`web/test/demo-backend.test.ts` checks every answer of the stand-in with the schemas that the
pages use for the real server.
