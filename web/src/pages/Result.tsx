import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, getRepos, startAnalysis, type Summary } from '../api.js';
import { CategoryStrip } from '../components/CategoryStrip.js';
import { FixList } from '../components/FixList.js';
import { History } from '../components/History.js';
import { ProgressPanel } from '../components/ProgressPanel.js';
import { ReposTable } from '../components/ReposTable.js';
import { SKIPPED_LABELS, formatDate, formatScore, toneOf } from '../format.js';
import { useAnalysis } from '../useAnalysis.js';
import { useAsync } from '../useAsync.js';

function skippedLine(skipped: Summary['skipped']): string | null {
  const parts = Object.entries(skipped)
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => `${count} ${(SKIPPED_LABELS[reason] ?? reason).toLowerCase()}`);

  return parts.length === 0 ? null : `Not scored: ${parts.join(', ')}.`;
}

function Repos({ id }: { id: string }) {
  const load = useCallback(() => getRepos(id), [id]);
  const { state } = useAsync(load);

  if (state.status === 'loading') {
    return <p className="empty">Loading repositories…</p>;
  }

  if (state.status === 'error') {
    return <p className="field-error">{state.error.message}</p>;
  }

  return <ReposTable analysisId={id} repos={state.data.repos} />;
}

function Report({
  summary,
  onRerun,
  rerunning,
}: {
  summary: Summary;
  onRerun: () => void;
  rerunning: boolean;
}) {
  const tone = toneOf(summary.profileScore);
  const skipped = skippedLine(summary.skipped);

  return (
    <div className="stack">
      <div>
        <div className="result-title">
          <h1>{summary.login ?? 'Analysis'}</h1>
          <p>
            Analysed on {formatDate(summary.finishedAt)}. Method {summary.rulesetVersion}.
          </p>
        </div>

        <div className="score-block">
          <div
            className={`score-num tone-${tone}`}
            role="img"
            aria-label={`Profile score ${formatScore(summary.profileScore)} out of 100`}
          >
            {formatScore(summary.profileScore)}
          </div>
          <div className="score-of" aria-hidden="true">
            / 100
          </div>
        </div>

        {summary.profileScore === null ? (
          <p className="notice">
            No repository could be scored, so there is no profile score. Forks and archived
            repositories are left out unless you include forks.
          </p>
        ) : (
          <p className="meta">
            A weighted average over the scored repositories; larger code repositories count more.{' '}
            {skipped}
          </p>
        )}

        {summary.stale && (
          <p className="notice" role="note">
            This result was made with an older version of the method. Run it again for a score that
            matches the current rules.
          </p>
        )}

        <CategoryStrip categories={summary.categories} />
      </div>

      <FixList fixes={summary.fixes} />
      {summary.login !== null && <History login={summary.login} currentId={summary.id} />}
      <Repos id={summary.id} />

      <p>
        <button className="btn btn-quiet" type="button" onClick={onRerun} disabled={rerunning}>
          {rerunning ? 'Starting…' : 'Run the analysis again'}
        </button>
      </p>
    </div>
  );
}

function ResultView({ id }: { id: string }) {
  const navigate = useNavigate();
  const { summary, live } = useAnalysis(id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rerun = useCallback(
    async (login: string | null, includeForks: boolean) => {
      if (login === null) {
        return;
      }

      setBusy(true);
      setError(null);

      try {
        const started = await startAnalysis(login, { includeForks, refresh: true });
        void navigate(`/a/${started.id}`);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : 'Something went wrong.');
      } finally {
        setBusy(false);
      }
    },
    [navigate],
  );

  if (summary.status === 'loading') {
    return <p className="empty">Loading…</p>;
  }

  if (summary.status === 'error') {
    return (
      <div className="alert" role="alert">
        <h1>
          {summary.error.status === 404 ? 'Analysis not found' : 'Could not load the analysis'}
        </h1>
        <p>{summary.error.message}</p>
        <p className="hint">
          <Link to="/">Check an account</Link>
        </p>
      </div>
    );
  }

  const data = summary.data;

  if (data.status === 'done') {
    return (
      <>
        <Report
          summary={data}
          rerunning={busy}
          onRerun={() => void rerun(data.login, data.includeForks)}
        />
        {error !== null && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </>
    );
  }

  return (
    <div className="stack">
      <h1>{data.login ?? 'Analysis'}</h1>
      <ProgressPanel
        event={data.status === 'failed' ? data : (live ?? data)}
        login={data.login}
        retrying={busy}
        onRetry={() => void rerun(data.login, data.includeForks)}
      />
      {error !== null && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Result() {
  const { id } = useParams();

  if (id === undefined) {
    return null;
  }

  // A new id starts from a clean state instead of showing the previous analysis.
  return <ResultView key={id} id={id} />;
}
