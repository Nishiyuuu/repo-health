import { useState, type FormEvent } from 'react';
import { ApiError, confirmDeletion, startDeletion, type DeletionChallenge } from '../api.js';
import { formatTime } from '../format.js';
import { isPlausibleLogin, normalizeLogin } from '../login.js';

type Step =
  | { name: 'ask' }
  | { name: 'prove'; login: string; challenge: DeletionChallenge }
  | { name: 'done'; login: string; analyses: number };

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong.';
}

export function DeleteData() {
  const [step, setStep] = useState<Step>({ name: 'ask' });
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask(event: FormEvent) {
    event.preventDefault();

    const login = normalizeLogin(value);

    if (!isPlausibleLogin(login)) {
      setError('Enter the GitHub username whose data you want to delete.');
      return;
    }

    setBusy(true);
    setError(null);

    try {
      setStep({ name: 'prove', login, challenge: await startDeletion(login) });
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 404
          ? 'Nothing is stored for this username.'
          : messageOf(caught),
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirm(login: string, challenge: DeletionChallenge) {
    setBusy(true);
    setError(null);

    try {
      const result = await confirmDeletion(login, challenge.token);

      setStep({ name: 'done', login, analyses: result.analyses });
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="delete-data" aria-labelledby="delete-title">
      <h2 id="delete-title">Delete the data of an account</h2>

      {step.name === 'ask' && (
        <form onSubmit={(event) => void ask(event)} noValidate>
          <p>
            Only the owner of a GitHub account can delete its data. To show that the account is
            yours, you will create a repository with a name that this page gives you.
          </p>
          <div className="field">
            <label htmlFor="delete-login">GitHub username</label>
            <div className="field-row">
              <input
                id="delete-login"
                type="text"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
              <button className="btn btn-quiet" type="submit" disabled={busy}>
                {busy ? 'Working…' : 'Get a deletion code'}
              </button>
            </div>
          </div>
        </form>
      )}

      {step.name === 'prove' && (
        <div>
          <ol className="steps">
            <li>
              On GitHub, sign in as <strong>{step.login}</strong> and create a{' '}
              <strong>public</strong> repository named{' '}
              <code className="code-name">{step.challenge.repoName}</code>. It can be empty.
            </li>
            <li>
              Come back and press the button. The code works until{' '}
              {formatTime(step.challenge.expiresAt)}.
            </li>
          </ol>
          <p>
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={() => void confirm(step.login, step.challenge)}
            >
              {busy ? 'Checking…' : `Delete the data of ${step.login}`}
            </button>
          </p>
        </div>
      )}

      {step.name === 'done' && (
        <p className="notice" role="status">
          The data of <strong>{step.login}</strong> was deleted:{' '}
          {step.analyses === 1 ? '1 analysis' : `${step.analyses} analyses`} with all results. You
          can delete the repository you created on GitHub now. Nothing about this account is
          collected again unless someone enters the username again.
        </p>
      )}

      {error !== null && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
