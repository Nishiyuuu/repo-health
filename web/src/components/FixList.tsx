import type { Fix } from '../api.js';
import { formatPoints } from '../format.js';

const SHOWN_REPOS = 4;

function repoList(repos: string[]): string {
  const names = repos.slice(0, SHOWN_REPOS).join(', ');
  const rest = repos.length - SHOWN_REPOS;

  return rest > 0 ? `${names} and ${rest} more` : names;
}

export function FixList({ fixes }: { fixes: Fix[] }) {
  return (
    <section aria-labelledby="fixes-title">
      <div className="section-head">
        <h2 id="fixes-title">What to fix first</h2>
        <p>Ordered by points gained for the effort</p>
      </div>
      {fixes.length === 0 ? (
        <p className="empty">Nothing to fix. Every applicable rule is already satisfied.</p>
      ) : (
        <ol className="fixes">
          {fixes.map((fix) => (
            <li key={fix.ruleId} className="fix">
              <div>
                <h3>{fix.title}</h3>
                <p>{fix.advice}</p>
              </div>
              <div className="fix-gain">
                +{formatPoints(Math.round(fix.gain * 10) / 10)}
                <small>points</small>
              </div>
              <p className="fix-repos">
                {fix.repos.length === 1 ? 'Repository: ' : 'Repositories: '}
                {repoList(fix.repos)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
