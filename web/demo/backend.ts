import { DEMO_REPOS } from './fixtures.js';
import {
  RULESET_VERSION,
  describeMethodology,
  ruleDetails,
  scoreAccount,
  summaryParts,
  type RepoRow,
} from './engine.js';

// A stand-in for the Repo Health server that runs in the page. It answers the same requests with
// the same shapes, the scores come from the real rules, and nothing leaves the browser.

const STEP_MS = 650;
const QUEUE_MS = 500;
const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;

type Run = {
  id: string;
  login: string;
  includeForks: boolean;
  startedAt: number;
  // Runs that were "already there" are finished from the start.
  instant: boolean;
  rows: RepoRow[];
};

export type Reply = { status: number; body: unknown };

export type Backend = {
  handle(method: string, url: string, body?: unknown): Reply;
  progressOf(id: string): unknown;
};

function fail(status: number, code: string, message: string): Reply {
  return { status, body: { error: { code, message } } };
}

export function createBackend(clock: () => number = Date.now): Backend {
  const runs = new Map<string, Run>();
  const seeded = new Set<string>();
  const tokens = new Map<string, string>();
  let counter = 0;

  function newId(): string {
    counter += 1;
    return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
  }

  function analyzed(run: Run): RepoRow[] {
    return run.rows.filter((row) => row.skippedReason === null);
  }

  // How many repositories have been looked at by now.
  function finishedCount(run: Run): number {
    if (run.instant) {
      return analyzed(run).length;
    }

    const elapsed = clock() - run.startedAt - QUEUE_MS;
    return Math.max(0, Math.min(analyzed(run).length, Math.floor(elapsed / STEP_MS)));
  }

  function statusOf(run: Run): 'queued' | 'running' | 'done' {
    if (run.instant) return 'done';
    const elapsed = clock() - run.startedAt;
    if (elapsed < QUEUE_MS) return 'queued';
    return finishedCount(run) < analyzed(run).length ? 'running' : 'done';
  }

  function finishedAt(run: Run): string | null {
    if (statusOf(run) !== 'done') return null;
    if (run.instant) return new Date(run.startedAt + 90_000).toISOString();
    return new Date(run.startedAt + QUEUE_MS + analyzed(run).length * STEP_MS).toISOString();
  }

  // Rows that exist at this moment: skipped ones at once, the others as they are finished.
  function visibleRows(run: Run): RepoRow[] {
    const done = new Set(
      analyzed(run)
        .slice(0, finishedCount(run))
        .map((row) => row.id),
    );
    return run.rows.filter((row) => row.skippedReason !== null || done.has(row.id));
  }

  function progressOf(run: Run) {
    const planned = analyzed(run).length;
    const status = statusOf(run);
    const rows = status === 'done' ? run.rows : visibleRows(run);

    return {
      status,
      progress: { finished: finishedCount(run), planned },
      profileScore: status === 'done' ? summaryParts(rows).profileScore : null,
      resumeAt: null,
      errorCode: null,
    };
  }

  function summaryOf(run: Run) {
    const done = statusOf(run) === 'done';
    const skipped: Record<string, number> = {};

    for (const row of run.rows) {
      if (row.skippedReason !== null) {
        skipped[row.skippedReason] = (skipped[row.skippedReason] ?? 0) + 1;
      }
    }

    const parts = done ? summaryParts(run.rows) : null;
    const event = progressOf(run);

    return {
      id: run.id,
      login: run.login,
      status: event.status,
      rulesetVersion: RULESET_VERSION,
      stale: false,
      includeForks: run.includeForks,
      profileScore: parts?.profileScore ?? null,
      reposTotal: DEMO_REPOS.length,
      reposAnalyzed: analyzed(run).length,
      resumeAt: null,
      errorCode: null,
      createdAt: new Date(run.startedAt).toISOString(),
      finishedAt: finishedAt(run),
      progress: event.progress,
      skipped,
      categories: parts?.categories ?? [],
      fixes: parts?.fixes ?? [],
    };
  }

  function repoView(row: RepoRow) {
    return {
      id: row.id,
      fullName: row.fullName,
      description: row.description,
      language: row.language,
      topics: row.topics,
      isFork: row.isFork,
      isArchived: row.isArchived,
      pushedAt: row.pushedAt,
      repoType: row.repoType,
      treeTruncated: row.treeTruncated,
      score: row.score,
      skippedReason: row.skippedReason,
    };
  }

  function addRun(login: string, includeForks: boolean, startedAt: number, instant: boolean): Run {
    const run: Run = {
      id: newId(),
      login,
      includeForks,
      startedAt,
      instant,
      rows: scoreAccount(login, includeForks, new Date(startedAt), instant ? 'earlier' : 'now'),
    };

    runs.set(run.id, run);
    return run;
  }

  // The first time a name is used, one older analysis of it already exists, so that the history
  // has something to compare with.
  function seed(login: string): void {
    const key = login.toLowerCase();

    if (!seeded.has(key)) {
      seeded.add(key);
      addRun(login, false, clock() - 5 * WEEK_MS, true);
    }
  }

  function runsOf(login: string): Run[] {
    return [...runs.values()].filter((run) => run.login.toLowerCase() === login.toLowerCase());
  }

  function startAnalysis(body: unknown): Reply {
    const { login, includeForks, refresh } = (body ?? {}) as {
      login?: string;
      includeForks?: boolean;
      refresh?: boolean;
    };

    if (typeof login !== 'string' || login === '') {
      return fail(400, 'BAD_REQUEST', 'A GitHub username is required.');
    }

    seed(login);

    const forks = includeForks === true;
    const existing = runsOf(login)
      .filter((run) => !run.instant && run.includeForks === forks)
      .at(-1);

    if (existing !== undefined && refresh !== true && clock() - existing.startedAt < HOUR_MS) {
      return {
        status: statusOf(existing) === 'done' ? 200 : 202,
        body: {
          id: existing.id,
          login: existing.login,
          status: statusOf(existing),
          reuse: statusOf(existing) === 'done' ? 'cached' : 'active',
        },
      };
    }

    const run = addRun(login, forks, clock(), false);
    return { status: 202, body: { id: run.id, login: run.login, status: 'queued', reuse: 'none' } };
  }

  function history(login: string): Reply {
    const finished = runsOf(login).filter((run) => statusOf(run) === 'done');

    if (finished.length === 0) {
      return fail(404, 'NOT_FOUND', 'Nothing found');
    }

    return {
      status: 200,
      body: {
        login: finished[0]?.login ?? login,
        entries: finished
          .map((run) => ({
            id: run.id,
            rulesetVersion: RULESET_VERSION,
            stale: false,
            includeForks: run.includeForks,
            profileScore: summaryParts(run.rows).profileScore,
            reposAnalyzed: analyzed(run).length,
            finishedAt: finishedAt(run),
          }))
          .sort((a, b) => Date.parse(b.finishedAt ?? '') - Date.parse(a.finishedAt ?? '')),
      },
    };
  }

  function handle(method: string, url: string, body?: unknown): Reply {
    const parsed = new URL(url, 'https://demo.invalid');
    const path = parsed.pathname.replace(/^\/api/, '');
    const verb = method.toUpperCase();
    let match: RegExpExecArray | null;

    if (verb === 'POST' && path === '/analyses') {
      return startAnalysis(body);
    }

    if (verb === 'GET' && path === '/status') {
      return { status: 200, body: { github: { paused: false, resumeAt: null } } };
    }

    if (verb === 'GET' && path === '/methodology') {
      return { status: 200, body: describeMethodology() };
    }

    if (verb === 'GET' && (match = /^\/analyses\/([^/]+)$/.exec(path))) {
      const run = runs.get(decodeURIComponent(match[1] ?? ''));
      return run === undefined
        ? fail(404, 'NOT_FOUND', 'Analysis not found')
        : { status: 200, body: summaryOf(run) };
    }

    if (verb === 'GET' && (match = /^\/analyses\/([^/]+)\/repos$/.exec(path))) {
      const run = runs.get(decodeURIComponent(match[1] ?? ''));

      if (run === undefined) return fail(404, 'NOT_FOUND', 'Analysis not found');

      const sort = parsed.searchParams.get('sort') ?? 'score';
      const direction = parsed.searchParams.get('order') === 'asc' ? 1 : -1;
      const rows = [...visibleRows(run)].sort((a, b) => {
        if (sort === 'name') return a.fullName.localeCompare(b.fullName) * direction;
        const left = sort === 'pushed' ? Date.parse(a.pushedAt ?? '') || 0 : (a.score ?? -1);
        const right = sort === 'pushed' ? Date.parse(b.pushedAt ?? '') || 0 : (b.score ?? -1);
        return (left - right) * direction || a.fullName.localeCompare(b.fullName);
      });

      return { status: 200, body: { repos: rows.map(repoView) } };
    }

    if (verb === 'GET' && (match = /^\/analyses\/([^/]+)\/repos\/([^/]+)$/.exec(path))) {
      const run = runs.get(decodeURIComponent(match[1] ?? ''));
      const row = run?.rows.find((candidate) => String(candidate.id) === match?.[2]);

      return row === undefined
        ? fail(404, 'NOT_FOUND', 'Repository not found in this analysis')
        : { status: 200, body: { ...repoView(row), rules: ruleDetails(row) } };
    }

    if (verb === 'GET' && (match = /^\/accounts\/([^/]+)\/history$/.exec(path))) {
      return history(decodeURIComponent(match[1] ?? ''));
    }

    if (verb === 'POST' && (match = /^\/accounts\/([^/]+)\/deletion$/.exec(path))) {
      const login = decodeURIComponent(match[1] ?? '');

      if (runsOf(login).length === 0) return fail(404, 'NOT_FOUND', 'Nothing found');

      const token = `demo${counter}${tokens.size}`.padEnd(16, '0');
      tokens.set(login.toLowerCase(), token);
      return {
        status: 200,
        body: {
          token,
          repoName: `repo-health-delete-${token}`,
          expiresAt: new Date(clock() + 30 * 60_000).toISOString(),
        },
      };
    }

    if (verb === 'DELETE' && (match = /^\/accounts\/([^/]+)$/.exec(path))) {
      const login = decodeURIComponent(match[1] ?? '').toLowerCase();
      const { token } = (body ?? {}) as { token?: string };

      if (tokens.get(login) === undefined || tokens.get(login) !== token) {
        return fail(403, 'NOT_VERIFIED', 'This deletion code is not valid or has expired');
      }

      const own = runsOf(login);
      for (const run of own) runs.delete(run.id);
      tokens.delete(login);
      seeded.delete(login);

      return { status: 200, body: { deleted: true, analyses: own.length } };
    }

    return fail(404, 'NOT_FOUND', 'There is nothing at this address');
  }

  return {
    handle,
    progressOf(id) {
      const run = runs.get(id);
      return run === undefined ? null : progressOf(run);
    },
  };
}
