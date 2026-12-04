import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../src/pages/Home.js';
import { METHODOLOGY } from './fixtures.js';
import { errorResponse, mockApi, renderRoute } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderHome() {
  return renderRoute('/', '/', <Home />);
}

describe('Home', () => {
  it('shows what is checked, from the methodology', async () => {
    mockApi({ 'GET /api/methodology': METHODOLOGY });

    renderHome();

    expect(await screen.findByText('README present')).toBeInTheDocument();
    expect(screen.getByText('30 points')).toBeInTheDocument();
  });

  it('says so when GitHub has no budget left, and when analyses will start', async () => {
    mockApi({
      'GET /api/methodology': METHODOLOGY,
      'GET /api/status': { github: { paused: true, resumeAt: '2026-12-04T12:30:00.000Z' } },
    });

    renderHome();

    expect(await screen.findByRole('status')).toHaveTextContent(/request limit is used up/);
    expect(screen.getByRole('status')).toHaveTextContent(/they start at \d\d:\d\d/);
    expect(screen.getByRole('button', { name: 'Check repositories' })).toBeEnabled();
  });

  it('shows no notice when GitHub is available', async () => {
    mockApi({
      'GET /api/methodology': METHODOLOGY,
      'GET /api/status': { github: { paused: false, resumeAt: null } },
    });

    renderHome();
    await screen.findByText('README present');

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('still works when the methodology cannot be loaded', async () => {
    mockApi({});

    renderHome();

    expect(screen.getByRole('button', { name: 'Check repositories' })).toBeEnabled();
    await waitFor(() => expect(screen.queryByText('What is checked')).not.toBeInTheDocument());
  });

  it('rejects an invalid username without calling the API', async () => {
    const { fetchFn } = mockApi({ 'GET /api/methodology': METHODOLOGY });
    const user = userEvent.setup();

    renderHome();
    await screen.findByText('README present');
    fetchFn.mockClear();

    await user.type(screen.getByLabelText('GitHub username'), 'not a name!');
    await user.click(screen.getByRole('button', { name: 'Check repositories' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Enter a GitHub username/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('starts an analysis from a pasted profile link and opens the result', async () => {
    const { calls } = mockApi({
      'GET /api/methodology': METHODOLOGY,
      'POST /api/analyses': { id: 'abc', login: 'octocat', status: 'queued', reuse: 'none' },
    });
    const user = userEvent.setup();

    renderRoute('/', '/', <Home />);

    await user.type(screen.getByLabelText('GitHub username'), 'https://github.com/octocat');
    await user.click(screen.getByLabelText('Include forks'));
    await user.click(screen.getByRole('button', { name: 'Check repositories' }));

    await screen.findByText('elsewhere');

    const post = calls.find((call) => call.init?.method === 'POST');

    expect(JSON.parse(String(post?.init?.body))).toEqual({ login: 'octocat', includeForks: true });
  });

  it('shows the message the server gives', async () => {
    mockApi({
      'GET /api/methodology': METHODOLOGY,
      'POST /api/analyses': errorResponse(
        429,
        'RATE_LIMITED',
        'Too many analyses. Try again later.',
      ),
    });
    const user = userEvent.setup();

    renderHome();

    await user.type(screen.getByLabelText('GitHub username'), 'octocat');
    await user.click(screen.getByRole('button', { name: 'Check repositories' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many analyses');
    expect(screen.getByRole('button', { name: 'Check repositories' })).toBeEnabled();
  });
});
