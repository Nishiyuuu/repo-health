import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { METHODOLOGY, repoDetail } from './fixtures.js';
import { errorResponse, mockApi, renderApp } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ID = '11111111-1111-4111-8111-111111111111';

describe('Repository page', () => {
  it('shows every rule with its evidence and advice only where points are missing', async () => {
    mockApi({ [`GET /api/analyses/${ID}/repos/1`]: repoDetail() });

    renderApp(`/a/${ID}/r/1`);

    expect(await screen.findByRole('heading', { name: 'octocat/alpha' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Score 80 out of 100' })).toBeInTheDocument();

    const tests = screen.getByRole('region', { name: 'Tests' });

    expect(within(tests).getByText('0 / 14')).toBeInTheDocument();
    expect(within(tests).getByText('Add a test folder and run it in CI.')).toBeInTheDocument();

    const docs = screen.getByRole('region', { name: 'Documentation' });

    expect(within(docs).getByText('5 / 5')).toBeInTheDocument();
    expect(within(docs).getByText('README.md found in the repository root.')).toBeInTheDocument();

    const ci = screen.getByRole('region', { name: 'CI' });

    expect(within(ci).getByText('Not applicable')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the results' })).toHaveAttribute(
      'href',
      `/a/${ID}`,
    );
  });

  it('warns about a partial file list', async () => {
    mockApi({ [`GET /api/analyses/${ID}/repos/1`]: repoDetail({ treeTruncated: true }) });

    renderApp(`/a/${ID}/r/1`);

    expect(await screen.findByText(/only part of this repository/)).toBeInTheDocument();
  });

  it('explains a repository that was not scored', async () => {
    mockApi({
      [`GET /api/analyses/${ID}/repos/1`]: repoDetail({
        score: null,
        skippedReason: 'archived',
        rules: [],
      }),
    });

    renderApp(`/a/${ID}/r/1`);

    expect(await screen.findByText('Archived.')).toBeInTheDocument();
    expect(screen.getByText(/Archived repositories are not scored/)).toBeInTheDocument();
  });

  it('handles a repository that is not in the analysis', async () => {
    mockApi({
      [`GET /api/analyses/${ID}/repos/9`]: errorResponse(
        404,
        'NOT_FOUND',
        'Repository not found in this analysis',
      ),
    });

    renderApp(`/a/${ID}/r/9`);

    expect(
      await screen.findByRole('heading', { name: 'Repository not found' }),
    ).toBeInTheDocument();
  });
});

describe('Methodology page', () => {
  it('lists the rules with how they are checked and where they can be wrong', async () => {
    mockApi({ 'GET /api/methodology': METHODOLOGY });

    renderApp('/methodology');

    expect(await screen.findByRole('heading', { name: 'How the score works' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Documentation (30 points)' })).toBeInTheDocument();
    expect(screen.getByText('Looks for a README file in the root.')).toBeInTheDocument();
    expect(
      screen.getByText('A tests folder does not prove the tests are good.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Every point has a rule.')).toBeInTheDocument();
    expect(screen.getByText('This is a heuristic.')).toBeInTheDocument();
  });

  it('reports a failure to load', async () => {
    mockApi({});

    renderApp('/methodology');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the method');
  });
});

describe('Static pages', () => {
  it('shows the privacy page', () => {
    renderApp('/privacy');

    expect(screen.getByRole('heading', { name: 'Privacy' })).toBeInTheDocument();
    expect(screen.getByText(/Source code or the content of any file/)).toBeInTheDocument();
  });

  it('shows a page for unknown addresses', () => {
    renderApp('/nowhere');

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('marks the current page in the navigation', () => {
    renderApp('/privacy');

    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('aria-current', 'page');
  });
});
