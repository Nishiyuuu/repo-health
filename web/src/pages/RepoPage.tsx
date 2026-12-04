import { useCallback } from 'react';
import { Link, useParams } from 'react-router';
import { getRepo, type RepoDetail } from '../api.js';
import {
  CATEGORY_LABELS,
  SKIPPED_EXPLANATIONS,
  SKIPPED_LABELS,
  formatDate,
  formatPoints,
  formatScore,
  toneOf,
} from '../format.js';
import { useAsync } from '../useAsync.js';

type Rule = RepoDetail['rules'][number];

function groupByCategory(rules: Rule[]): [string, Rule[]][] {
  const groups = new Map<string, Rule[]>();

  for (const rule of rules) {
    const label = rule.category === null ? 'Other' : CATEGORY_LABELS[rule.category];

    groups.set(label, [...(groups.get(label) ?? []), rule]);
  }

  return [...groups];
}

function RuleItem({ rule }: { rule: Rule }) {
  const full = rule.points >= rule.maxPoints;

  return (
    <li className={rule.applicable ? 'rule' : 'rule rule-skipped'}>
      <div className="rule-head">
        <h3>{rule.title}</h3>
        <span className="rule-points">
          {rule.applicable ? (
            `${formatPoints(rule.points)} / ${formatPoints(rule.maxPoints)}`
          ) : (
            <span>Not applicable</span>
          )}
        </span>
      </div>
      <p className="rule-evidence">{rule.evidence}</p>
      {rule.applicable && !full && rule.advice !== null && (
        <p className="rule-advice">{rule.advice}</p>
      )}
    </li>
  );
}

function RepoView({ analysisId, repoId }: { analysisId: string; repoId: string }) {
  const load = useCallback(() => getRepo(analysisId, repoId), [analysisId, repoId]);
  const { state } = useAsync(load);
  const back = (
    <Link className="back" to={`/a/${analysisId}`}>
      Back to the results
    </Link>
  );

  if (state.status === 'loading') {
    return <p className="empty">Loading…</p>;
  }

  if (state.status === 'error') {
    return (
      <div className="alert" role="alert">
        <h1>
          {state.error.status === 404 ? 'Repository not found' : 'Could not load the repository'}
        </h1>
        <p>{state.error.message}</p>
        <p className="hint">{back}</p>
      </div>
    );
  }

  const repo = state.data;

  return (
    <div className="stack">
      <div>
        {back}
        <h1>{repo.fullName}</h1>
        {repo.description !== null && <p className="lede">{repo.description}</p>}
        <p className="meta">
          {[
            repo.language,
            repo.repoType === null ? null : `${repo.repoType} repository`,
            `last push ${formatDate(repo.pushedAt)}`,
            repo.isFork ? 'fork' : null,
            repo.isArchived ? 'archived' : null,
          ]
            .filter((part) => part !== null)
            .join(', ')}
        </p>
      </div>

      {repo.skippedReason === null ? (
        <>
          <div className="score-block">
            <div
              className={`score-num tone-${toneOf(repo.score)}`}
              role="img"
              aria-label={`Score ${formatScore(repo.score)} out of 100`}
            >
              {formatScore(repo.score)}
            </div>
            <div className="score-of" aria-hidden="true">
              / 100
            </div>
          </div>

          {repo.treeTruncated && (
            <p className="notice" role="note">
              GitHub returned only part of this repository&apos;s file list, so some checks may miss
              files that exist.
            </p>
          )}

          {groupByCategory(repo.rules).map(([label, rules]) => (
            <section key={label} aria-label={label}>
              <div className="section-head">
                <h2>{label}</h2>
              </div>
              <ul className="rules">
                {rules.map((rule) => (
                  <RuleItem key={rule.ruleId} rule={rule} />
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : (
        <div className="notice">
          <strong>{SKIPPED_LABELS[repo.skippedReason] ?? repo.skippedReason}.</strong>{' '}
          {SKIPPED_EXPLANATIONS[repo.skippedReason] ?? 'This repository was not scored.'}
        </div>
      )}
    </div>
  );
}

export function RepoPage() {
  const { id, repoId } = useParams();

  if (id === undefined || repoId === undefined) {
    return null;
  }

  return <RepoView key={`${id}/${repoId}`} analysisId={id} repoId={repoId} />;
}
