import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorResponse, mockApi, renderApp } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

const TOKEN = 'a'.repeat(32);
const CHALLENGE = {
  token: TOKEN,
  repoName: `repo-health-delete-${TOKEN}`,
  expiresAt: '2026-12-04T12:30:00.000Z',
};

describe('Privacy page, deleting data', () => {
  it('asks for a repository to be created, then deletes once it exists', async () => {
    const { calls } = mockApi({
      'POST /api/accounts/octocat/deletion': CHALLENGE,
      'DELETE /api/accounts/octocat': { deleted: true, analyses: 2 },
    });
    const user = userEvent.setup();

    renderApp('/privacy');
    await user.type(screen.getByLabelText('GitHub username'), 'https://github.com/octocat');
    await user.click(screen.getByRole('button', { name: 'Get a deletion code' }));

    expect(await screen.findByText(CHALLENGE.repoName)).toBeInTheDocument();
    expect(screen.getByText(/The code works until \d\d:\d\d\./)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete the data of octocat' }));

    expect(await screen.findByRole('status')).toHaveTextContent(/2 analyses with all results/);

    const deletion = calls.find((call) => call.init?.method === 'DELETE');

    expect(JSON.parse(String(deletion?.init?.body))).toEqual({ token: TOKEN });
  });

  it('shows what is missing when the repository has not been created yet', async () => {
    mockApi({
      'POST /api/accounts/octocat/deletion': CHALLENGE,
      'DELETE /api/accounts/octocat': errorResponse(
        403,
        'NOT_VERIFIED',
        `Create a public repository named ${CHALLENGE.repoName} on this GitHub account, then try again`,
      ),
    });
    const user = userEvent.setup();

    renderApp('/privacy');
    await user.type(screen.getByLabelText('GitHub username'), 'octocat');
    await user.click(screen.getByRole('button', { name: 'Get a deletion code' }));
    await user.click(await screen.findByRole('button', { name: 'Delete the data of octocat' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Create a public repository/);
    // The code is still on screen, so the owner can create the repository and press again.
    expect(screen.getByRole('button', { name: 'Delete the data of octocat' })).toBeEnabled();
  });

  it('says so when nothing is stored for the username', async () => {
    mockApi({
      'POST /api/accounts/ghost/deletion': errorResponse(404, 'NOT_FOUND', 'No analysis'),
    });
    const user = userEvent.setup();

    renderApp('/privacy');
    await user.type(screen.getByLabelText('GitHub username'), 'ghost');
    await user.click(screen.getByRole('button', { name: 'Get a deletion code' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nothing is stored for this username.',
    );
  });

  it('does not call the API for an invalid username', async () => {
    const { fetchFn } = mockApi({});
    const user = userEvent.setup();

    renderApp('/privacy');
    await user.type(screen.getByLabelText('GitHub username'), 'not valid!');
    await user.click(screen.getByRole('button', { name: 'Get a deletion code' }));

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
