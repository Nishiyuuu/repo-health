import { screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { METHODOLOGY, REPOS, repoDetail, summary } from './fixtures.js';
import { FakeEventSource, mockApi, renderApp } from './helpers.js';

const ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  FakeEventSource.reset();
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// jsdom does not load the stylesheet, so colour contrast cannot be measured here. It is
// checked in a real browser by the E2E run.
async function violations(): Promise<string[]> {
  const results = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false } },
  });

  return results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
}

describe('Accessibility, axe checks', () => {
  it('finds a problem when there is one', async () => {
    document.body.innerHTML = '<img src="x.png"><button></button>';

    expect(await violations()).toEqual(
      expect.arrayContaining([
        expect.stringContaining('image-alt'),
        expect.stringContaining('button-name'),
      ]),
    );

    document.body.innerHTML = '';
  });

  it('home page', async () => {
    mockApi({
      'GET /api/methodology': METHODOLOGY,
      'GET /api/status': { github: { paused: false, resumeAt: null } },
    });

    renderApp('/');
    await screen.findByText('README present');

    expect(await violations()).toEqual([]);
  });

  it('home page while GitHub is paused', async () => {
    mockApi({
      'GET /api/methodology': METHODOLOGY,
      'GET /api/status': { github: { paused: true, resumeAt: '2026-12-04T12:30:00.000Z' } },
    });

    renderApp('/');
    await screen.findByRole('status');

    expect(await violations()).toEqual([]);
  });

  it('result of a finished analysis', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: summary(),
      [`GET /api/analyses/${ID}/repos`]: { repos: REPOS },
      'GET /api/accounts/octocat/history': { login: 'octocat', entries: [] },
    });

    renderApp(`/a/${ID}`);
    await screen.findByRole('heading', { name: 'octocat' });

    expect(await violations()).toEqual([]);
  });

  it('result of a running analysis', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: summary({
        status: 'running',
        profileScore: null,
        progress: { finished: 1, planned: 4 },
        categories: [],
        fixes: [],
      }),
      [`GET /api/analyses/${ID}/repos`]: { repos: [] },
    });

    renderApp(`/a/${ID}`);
    await waitFor(() => expect(screen.getByRole('progressbar')).toBeInTheDocument());

    expect(await violations()).toEqual([]);
  });

  it('result of a failed analysis', async () => {
    mockApi({
      [`GET /api/analyses/${ID}`]: summary({
        status: 'failed',
        errorCode: 'USER_NOT_FOUND',
        profileScore: null,
        categories: [],
        fixes: [],
      }),
      [`GET /api/analyses/${ID}/repos`]: { repos: [] },
    });

    renderApp(`/a/${ID}`);
    await screen.findByRole('alert');

    expect(await violations()).toEqual([]);
  });

  it('repository page', async () => {
    mockApi({ [`GET /api/analyses/${ID}/repos/1`]: repoDetail() });

    renderApp(`/a/${ID}/r/1`);
    await screen.findByRole('heading', { name: 'octocat/alpha' });

    expect(await violations()).toEqual([]);
  });

  it('methodology page', async () => {
    mockApi({ 'GET /api/methodology': METHODOLOGY });

    renderApp('/methodology');
    await screen.findByRole('heading', { level: 1 });

    expect(await violations()).toEqual([]);
  });

  it('privacy page', async () => {
    mockApi({});

    renderApp('/privacy');
    await screen.findByLabelText('GitHub username');

    expect(await violations()).toEqual([]);
  });

  it('page that does not exist', async () => {
    mockApi({});

    renderApp('/nothing-here');
    await screen.findByRole('heading', { level: 1 });

    expect(await violations()).toEqual([]);
  });
});
