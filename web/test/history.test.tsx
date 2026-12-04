import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { History, comparable } from '../src/components/History.js';
import { errorResponse, mockApi } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function entry(id: string, score: number | null, finishedAt: string, extra = {}) {
  return {
    id,
    rulesetVersion: 'v1',
    stale: false,
    includeForks: false,
    profileScore: score,
    reposAnalyzed: 5,
    finishedAt,
    ...extra,
  };
}

const ENTRIES = [
  entry('c', 71.6, '2026-12-03T10:00:00Z'),
  entry('b', 58, '2026-11-20T10:00:00Z'),
  entry('a', 58.4, '2026-11-01T10:00:00Z'),
];

function renderHistory(currentId = 'c') {
  return render(
    <MemoryRouter>
      <History login="octocat" currentId={currentId} />
    </MemoryRouter>,
  );
}

describe('History', () => {
  it('lists the runs newest first with the change since the previous one', async () => {
    mockApi({ 'GET /api/accounts/octocat/history': { login: 'octocat', entries: ENTRIES } });

    renderHistory();

    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');

    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('72');
    expect(rows[0]).toHaveTextContent('+14');
    expect(rows[0]).toHaveTextContent('this result');
    expect(rows[1]).toHaveTextContent('no change');
    expect(within(rows[1] as HTMLElement).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      '/a/b',
    );
    expect(screen.getByText('3 runs')).toBeInTheDocument();
  });

  it('shows nothing for a first run', async () => {
    const { fetchFn } = mockApi({
      'GET /api/accounts/octocat/history': {
        login: 'octocat',
        entries: [entry('c', 71.6, '2026-12-03T10:00:00Z')],
      },
    });

    const { container } = renderHistory();

    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('says that runs of another method version are not compared', async () => {
    mockApi({
      'GET /api/accounts/octocat/history': {
        login: 'octocat',
        entries: [...ENTRIES, entry('old', 30, '2026-10-01T10:00:00Z', { rulesetVersion: 'v0' })],
      },
    });

    renderHistory();

    expect(
      await screen.findByText(/1 other run was made with another version/),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows nothing when the history cannot be loaded', async () => {
    mockApi({
      'GET /api/accounts/octocat/history': errorResponse(404, 'NOT_FOUND', 'No analysis'),
    });

    const { container } = renderHistory();

    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

describe('comparable', () => {
  it('keeps runs with the same method and fork choice, oldest first, with a score', () => {
    const current = entry('c', 70, '2026-12-03T10:00:00Z');
    const runs = comparable(
      [
        current,
        entry('b', 60, '2026-11-20T10:00:00Z'),
        entry('x', 50, '2026-11-10T10:00:00Z', { includeForks: true }),
        entry('y', 40, '2026-11-05T10:00:00Z', { rulesetVersion: 'v0' }),
        entry('z', null, '2026-11-01T10:00:00Z'),
      ],
      current,
    );

    expect(runs.map((run) => run.id)).toEqual(['b', 'c']);
  });
});
