import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { RepoView } from '../api.js';
import {
  SKIPPED_EXPLANATIONS,
  SKIPPED_LABELS,
  formatDate,
  formatScore,
  toneOf,
} from '../format.js';

type Sort = 'score' | 'name' | 'pushed';
type TypeFilter = 'all' | 'code' | 'docs' | 'config';

const SORTS: Record<Sort, string> = {
  score: 'Score',
  name: 'Name',
  pushed: 'Last push',
};

function compare(sort: Sort, a: RepoView, b: RepoView): number {
  if (sort === 'name') {
    return a.fullName.localeCompare(b.fullName);
  }

  const left = sort === 'pushed' ? Date.parse(a.pushedAt ?? '') || 0 : (a.score ?? -1);
  const right = sort === 'pushed' ? Date.parse(b.pushedAt ?? '') || 0 : (b.score ?? -1);

  return right - left || a.fullName.localeCompare(b.fullName);
}

export function ReposTable({ analysisId, repos }: { analysisId: string; repos: RepoView[] }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('score');
  const [type, setType] = useState<TypeFilter>('all');
  const [showSkipped, setShowSkipped] = useState(false);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();

    return repos
      .filter((repo) => showSkipped || repo.skippedReason === null)
      .filter((repo) => type === 'all' || repo.repoType === type)
      .filter((repo) => needle === '' || repo.fullName.toLowerCase().includes(needle))
      .sort((a, b) => compare(sort, a, b));
  }, [repos, query, sort, type, showSkipped]);

  const skippedCount = repos.filter((repo) => repo.skippedReason !== null).length;

  return (
    <section aria-labelledby="repos-title">
      <div className="section-head">
        <h2 id="repos-title">Repositories</h2>
        <p aria-live="polite">
          {shown.length} of {repos.length} shown
        </p>
      </div>

      <div className="toolbar">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter by name"
          aria-label="Filter repositories by name"
        />
        <select
          value={type}
          onChange={(event) => setType(event.target.value as TypeFilter)}
          aria-label="Repository type"
        >
          <option value="all">All types</option>
          <option value="code">Code</option>
          <option value="docs">Documents</option>
          <option value="config">Configuration</option>
        </select>
        <select
          value={sort}
          onChange={(event) => setSort(event.target.value as Sort)}
          aria-label="Sort by"
        >
          {Object.entries(SORTS).map(([value, label]) => (
            <option key={value} value={value}>
              Sort by {label.toLowerCase()}
            </option>
          ))}
        </select>
        {skippedCount > 0 && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={showSkipped}
              onChange={(event) => setShowSkipped(event.target.checked)}
            />
            Show {skippedCount} not scored
          </label>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="empty">No repository matches these filters.</p>
      ) : (
        <div className="table-wrap">
          <table className="repos">
            <thead>
              <tr>
                <th scope="col">Repository</th>
                <th scope="col">Language</th>
                <th scope="col">Last push</th>
                <th scope="col" className="num">
                  Score
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((repo) => (
                <tr key={repo.id}>
                  <td>
                    {repo.skippedReason === null ? (
                      <Link to={`/a/${analysisId}/r/${repo.id}`}>{repo.fullName}</Link>
                    ) : (
                      repo.fullName
                    )}
                    {repo.repoType !== null && repo.repoType !== 'code' && (
                      <span className="tag">
                        {repo.repoType === 'docs' ? 'documents' : 'config'}
                      </span>
                    )}
                    {repo.description !== null && (
                      <span className="repo-desc">{repo.description}</span>
                    )}
                  </td>
                  <td>{repo.language ?? '–'}</td>
                  <td>{formatDate(repo.pushedAt)}</td>
                  <td className={`num tone-${toneOf(repo.score)}`}>
                    {repo.skippedReason === null ? (
                      formatScore(repo.score)
                    ) : (
                      <span title={SKIPPED_EXPLANATIONS[repo.skippedReason]}>
                        {SKIPPED_LABELS[repo.skippedReason] ?? repo.skippedReason}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
