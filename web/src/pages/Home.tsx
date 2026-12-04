import { useCallback, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError, getMethodology, getServiceStatus, startAnalysis } from '../api.js';
import { CATEGORY_LABELS, formatTime } from '../format.js';
import { isPlausibleLogin, normalizeLogin } from '../login.js';
import { useAsync } from '../useAsync.js';

function HowItScores() {
  const load = useCallback(() => getMethodology(), []);
  const { state: methodology } = useAsync(load);

  if (methodology.status !== 'ready') {
    return null;
  }

  const { categories, rules } = methodology.data;

  return (
    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title">What is checked</h2>
      <ul className="how-list">
        {categories.map(({ category, points }) => (
          <li key={category}>
            <strong>{CATEGORY_LABELS[category]}</strong>
            <span>
              {rules
                .filter((rule) => rule.category === category)
                .map((rule) => rule.title)
                .join(', ')}
            </span>
            <span>{points} points</span>
          </li>
        ))}
      </ul>
      <p className="hint">
        Each rule shows its evidence and advice.{' '}
        <Link to="/methodology">Read the full method.</Link>
      </p>
    </section>
  );
}

function PausedNotice() {
  const load = useCallback(() => getServiceStatus(), []);
  const { state } = useAsync(load);

  if (state.status !== 'ready' || !state.data.github.paused) {
    return null;
  }

  const { resumeAt } = state.data.github;

  return (
    <p className="notice" role="status">
      GitHub&apos;s request limit is used up for now. New analyses are accepted and wait in the
      queue
      {resumeAt === null ? '.' : `; they start at ${formatTime(resumeAt)}.`}
    </p>
  );
}

export function Home() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [includeForks, setIncludeForks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();

    const login = normalizeLogin(value);

    if (!isPlausibleLogin(login)) {
      setError('Enter a GitHub username such as octocat, or paste a link to a profile.');
      return;
    }

    setError(null);
    setBusy(true);

    try {
      const started = await startAnalysis(login, { includeForks });
      void navigate(`/a/${started.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <div>
      <h1>How healthy are your GitHub repositories?</h1>
      <p className="lede">
        Enter a GitHub username. Repo Health checks the public repositories, gives a score from 0 to
        100 and lists what to fix first, with the evidence behind every point.
      </p>

      <PausedNotice />

      <form className="login-form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="field">
          <label htmlFor="login">GitHub username</label>
          <div className="field-row">
            <input
              id="login"
              type="text"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="octocat"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={error !== null}
              aria-describedby={error === null ? 'login-hint' : 'login-error login-hint'}
            />
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'Starting…' : 'Check repositories'}
            </button>
          </div>
        </div>
        {error !== null && (
          <p className="field-error" id="login-error" role="alert">
            {error}
          </p>
        )}
        <label className="checkbox">
          <input
            type="checkbox"
            checked={includeForks}
            onChange={(event) => setIncludeForks(event.target.checked)}
          />
          Include forks
        </label>
        <p className="hint" id="login-hint">
          Only public data is used and source code is never stored. A first run takes about a
          minute.
        </p>
      </form>

      <HowItScores />
    </div>
  );
}
