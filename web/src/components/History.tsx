import { useCallback } from 'react';
import { Link } from 'react-router';
import { getHistory, type History as HistoryData } from '../api.js';
import { formatDate, formatScore } from '../format.js';
import { useAsync } from '../useAsync.js';

type Entry = HistoryData['entries'][number];

const WIDTH = 600;
const HEIGHT = 120;
const PAD = 12;

// Scores of different rule versions or with and without forks do not measure the same thing,
// so only the runs that match the one on screen are drawn and compared.
export function comparable(entries: Entry[], current: Entry): Entry[] {
  return entries
    .filter(
      (entry) =>
        entry.profileScore !== null &&
        entry.rulesetVersion === current.rulesetVersion &&
        entry.includeForks === current.includeForks,
    )
    .sort((a, b) => Date.parse(a.finishedAt ?? '') - Date.parse(b.finishedAt ?? ''));
}

function Chart({ runs, currentId }: { runs: Entry[]; currentId: string }) {
  const x = (index: number) =>
    runs.length === 1 ? WIDTH / 2 : PAD + (index * (WIDTH - 2 * PAD)) / (runs.length - 1);
  const y = (score: number) => HEIGHT - PAD - (score / 100) * (HEIGHT - 2 * PAD);
  const points = runs.map((run, index) => `${x(index)},${y(run.profileScore ?? 0)}`).join(' ');

  return (
    <svg className="history-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      {[0, 50, 100].map((mark) => (
        <line key={mark} className="history-grid" x1={0} x2={WIDTH} y1={y(mark)} y2={y(mark)} />
      ))}
      <polyline className="history-line" points={points} fill="none" />
      {runs.map((run, index) => (
        <circle
          key={run.id}
          className={run.id === currentId ? 'history-dot history-dot-current' : 'history-dot'}
          cx={x(index)}
          cy={y(run.profileScore ?? 0)}
          r={run.id === currentId ? 5 : 3.5}
        />
      ))}
    </svg>
  );
}

function change(runs: Entry[], index: number): string {
  const previous = runs[index - 1]?.profileScore;
  const score = runs[index]?.profileScore;

  if (previous === undefined || previous === null || score === undefined || score === null) {
    return '';
  }

  const delta = Math.round(score) - Math.round(previous);

  return delta === 0 ? 'no change' : `${delta > 0 ? '+' : '−'}${Math.abs(delta)}`;
}

export function History({ login, currentId }: { login: string; currentId: string }) {
  const load = useCallback(() => getHistory(login), [login]);
  const { state } = useAsync(load);

  if (state.status !== 'ready') {
    return null;
  }

  const current = state.data.entries.find((entry) => entry.id === currentId);

  if (current === undefined) {
    return null;
  }

  const runs = comparable(state.data.entries, current);
  const others = state.data.entries.length - runs.length;

  // One run is not a history yet.
  if (runs.length < 2) {
    return null;
  }

  return (
    <section aria-labelledby="history-title">
      <div className="section-head">
        <h2 id="history-title">Score over time</h2>
        <p>{runs.length} runs</p>
      </div>
      <Chart runs={runs} currentId={currentId} />
      <ol className="history-list" reversed>
        {[...runs].reverse().map((run) => {
          const index = runs.indexOf(run);

          return (
            <li key={run.id}>
              <span>{formatDate(run.finishedAt)}</span>
              <strong>{formatScore(run.profileScore)}</strong>
              <span className="history-change">{change(runs, index)}</span>
              {run.id === currentId ? (
                <span className="tag">this result</span>
              ) : (
                <Link to={`/a/${run.id}`}>Open</Link>
              )}
            </li>
          );
        })}
      </ol>
      {others > 0 && (
        <p className="hint">
          {others} other {others === 1 ? 'run was' : 'runs were'} made with another version of the
          method or with a different choice about forks, so {others === 1 ? 'it is' : 'they are'}{' '}
          not compared here.
        </p>
      )}
    </section>
  );
}
