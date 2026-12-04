import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ReposTable } from '../src/components/ReposTable.js';
import { REPOS } from './fixtures.js';

function renderTable() {
  return render(
    <MemoryRouter>
      <ReposTable analysisId="a1" repos={REPOS} />
    </MemoryRouter>,
  );
}

function names(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]?.textContent ?? '');
}

describe('ReposTable', () => {
  it('lists scored repositories by score and hides the skipped ones', () => {
    renderTable();

    expect(names().map((name) => name.slice(0, 13))).toEqual([
      'octocat/alpha',
      'octocat/notes',
      'octocat/beta',
    ]);
    expect(screen.getByText('3 of 4 shown')).toBeInTheDocument();
  });

  it('shows why a repository was not scored once asked', async () => {
    const user = userEvent.setup();

    renderTable();
    await user.click(screen.getByLabelText('Show 1 not scored'));

    const row = screen.getByRole('row', { name: /octocat\/forked/ });

    expect(within(row).getByText('Fork')).toHaveAttribute('title', expect.stringMatching(/Forks/));
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
  });

  it('sorts by name and by last push', async () => {
    const user = userEvent.setup();

    renderTable();
    await user.selectOptions(screen.getByLabelText('Sort by'), 'name');

    expect(names().map((name) => name.slice(0, 13))).toEqual([
      'octocat/alpha',
      'octocat/beta',
      'octocat/notes',
    ]);

    await user.selectOptions(screen.getByLabelText('Sort by'), 'pushed');

    expect(names()[0]).toMatch(/^octocat\/beta/);
  });

  it('filters by name and by type', async () => {
    const user = userEvent.setup();

    renderTable();
    await user.type(screen.getByLabelText('Filter repositories by name'), 'BET');

    expect(names()).toHaveLength(1);
    expect(names()[0]).toMatch(/^octocat\/beta/);

    await user.clear(screen.getByLabelText('Filter repositories by name'));
    await user.selectOptions(screen.getByLabelText('Repository type'), 'docs');

    expect(names()).toHaveLength(1);
    expect(names()[0]).toMatch(/^octocat\/notes/);
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();

    renderTable();
    await user.type(screen.getByLabelText('Filter repositories by name'), 'zzz');

    expect(screen.getByText('No repository matches these filters.')).toBeInTheDocument();
  });
});
