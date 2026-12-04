import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPOS, summary } from './fixtures.js';
import { FakeEventSource, errorResponse, mockApi, renderApp } from './helpers.js';

const ID = '11111111-1111-4111-8111-111111111111';
const PATH = `/a/${ID}`;

beforeEach(() => {
  FakeEventSource.reset();
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Result, finished analysis', () => {
  function mockDone(overrides = {}) {
    return mockApi({
      [`GET /api/analyses/${ID}`]: summary(overrides),
      [`GET /api/analyses/${ID}/repos`]: { repos: REPOS },
    });
  }

  it('shows the score, categories, fixes and repositories', async () => {
    mockDone();

    renderApp(PATH);

    expect(await screen.findByRole('heading', { name: 'octocat' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Profile score 72 out of 100' })).toBeInTheDocument();

    const strip = screen.getByRole('list', { name: 'Score by category' });

    expect(within(strip).getByText('Documentation')).toBeInTheDocument();
    expect(within(strip).getByText(/not applicable/)).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Add automated tests' })).toBeInTheDocument();
    expect(screen.getByText('+6.5')).toBeInTheDocument();
    expect(screen.getByText(/and 2 more/)).toBeInTheDocument();

    expect(await screen.findByRole('link', { name: 'octocat/alpha' })).toHaveAttribute(
      'href',
      `${PATH}/r/1`,
    );
    expect(screen.getByText(/Not scored: 1 fork, 1 archived\./)).toBeInTheDocument();
    // Skipped repositories are hidden until asked for.
    expect(screen.queryByText('octocat/forked')).not.toBeInTheDocument();
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('warns when the result comes from an older method', async () => {
    mockDone({ stale: true });

    renderApp(PATH);

    expect(await screen.findByText(/older version of the method/)).toBeInTheDocument();
  });

  it('explains an account with nothing to score', async () => {
    mockDone({ profileScore: null, categories: [], fixes: [] });

    renderApp(PATH);

    expect(await screen.findByText(/No repository could be scored/)).toBeInTheDocument();
    expect(
      screen.getByText('Nothing to fix. Every applicable rule is already satisfied.'),
    ).toBeInTheDocument();
  });

  it('runs the analysis again and opens the new one', async () => {
    const { calls } = mockApi({
      [`GET /api/analyses/${ID}`]: summary({ includeForks: true }),
      [`GET /api/analyses/${ID}/repos`]: { repos: REPOS },
      'POST /api/analyses': { id: 'new-id', login: 'octocat', status: 'queued', reuse: 'none' },
      'GET /api/analyses/new-id': summary({ id: 'new-id', status: 'queued', profileScore: null }),
    });
    const user = userEvent.setup();

    renderApp(PATH);
    await user.click(await screen.findByRole('button', { name: 'Run the analysis again' }));

    expect(await screen.findByText('Waiting for a free worker')).toBeInTheDocument();

    const post = calls.find((call) => call.init?.method === 'POST');

    expect(JSON.parse(String(post?.init?.body))).toEqual({
      login: 'octocat',
      includeForks: true,
      refresh: true,
    });
  });

  it('shows the cooldown message when running again too soon', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: summary(),
      [`GET /api/analyses/${ID}/repos`]: { repos: REPOS },
      'POST /api/analyses': errorResponse(
        429,
        'REFRESH_COOLDOWN',
        'Wait 9 minutes before refreshing.',
      ),
    });
    const user = userEvent.setup();

    renderApp(PATH);
    await user.click(await screen.findByRole('button', { name: 'Run the analysis again' }));

    expect(await screen.findByText('Wait 9 minutes before refreshing.')).toBeInTheDocument();
  });
});

describe('Result, analysis in progress', () => {
  it('follows the progress stream and loads the report when it is done', async () => {
    let finished = false;

    mockApi({
      [`GET /api/analyses/${ID}`]: () =>
        finished
          ? summary()
          : summary({
              status: 'running',
              profileScore: null,
              categories: [],
              fixes: [],
              progress: { finished: 0, planned: 4 },
            }),
      [`GET /api/analyses/${ID}/repos`]: { repos: REPOS },
    });

    renderApp(PATH);

    expect(await screen.findByText('Checking repositories')).toBeInTheDocument();

    const source = FakeEventSource.instances[0];

    expect(source?.url).toBe(`/api/analyses/${ID}/events`);

    act(() => {
      source?.emit('progress', {
        status: 'running',
        progress: { finished: 2, planned: 4 },
        profileScore: null,
        resumeAt: null,
        errorCode: null,
      });
    });

    expect(screen.getByText('2 of 4 repositories checked.')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');

    finished = true;
    act(() => {
      source?.emit('progress', {
        status: 'done',
        progress: { finished: 4, planned: 4 },
        profileScore: 72.4,
        resumeAt: null,
        errorCode: null,
      });
    });

    expect(
      await screen.findByRole('img', { name: 'Profile score 72 out of 100' }),
    ).toBeInTheDocument();
    expect(source?.closed).toBe(true);
  });

  it('ignores a malformed event', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: summary({
        status: 'queued',
        profileScore: null,
        categories: [],
      }),
    });

    renderApp(PATH);
    await screen.findByText('Waiting for a free worker');

    act(() => {
      FakeEventSource.instances[0]?.emit('progress', 'not json');
      FakeEventSource.instances[0]?.emit('progress', { status: 'nonsense' });
    });

    expect(screen.getByText('Waiting for a free worker')).toBeInTheDocument();
  });

  it('tells the reader when GitHub is rate limiting', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: summary({
        status: 'waiting_rate_limit',
        resumeAt: '2026-12-01T10:30:00.000Z',
        profileScore: null,
        categories: [],
      }),
    });

    renderApp(PATH);

    expect(await screen.findByText('Waiting for GitHub')).toBeInTheDocument();
    expect(screen.getByText(/The analysis continues at \d\d:\d\d\./)).toBeInTheDocument();
  });

  it('shows a failure with a way to try again', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: summary({
        status: 'failed',
        errorCode: 'NotFoundError',
        profileScore: null,
        categories: [],
      }),
    });

    renderApp(PATH);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'GitHub could not find this account.',
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(FakeEventSource.instances).toHaveLength(0);
  });
});

describe('Result, errors', () => {
  it('says so when the analysis does not exist', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: errorResponse(404, 'NOT_FOUND', 'Analysis not found'),
    });

    renderApp(PATH);

    expect(await screen.findByRole('heading', { name: 'Analysis not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Check an account' })).toHaveAttribute('href', '/');
  });

  it('says so when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });

    renderApp(PATH);

    expect(
      await screen.findByRole('heading', { name: 'Could not load the analysis' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/did not answer/)).toBeInTheDocument();
  });
});
