import { useCallback } from 'react';
import { getMethodology } from '../api.js';
import { CATEGORY_LABELS } from '../format.js';
import { useAsync } from '../useAsync.js';

export function Methodology() {
  const load = useCallback(() => getMethodology(), []);
  const { state } = useAsync(load);

  if (state.status === 'loading') {
    return <p className="empty">Loading…</p>;
  }

  if (state.status === 'error') {
    return (
      <div className="alert" role="alert">
        <h1>Could not load the method</h1>
        <p>{state.error.message}</p>
      </div>
    );
  }

  const { version, categories, rules, principles, limitations } = state.data;

  return (
    <article className="prose">
      <h1>How the score works</h1>
      <p className="lede">
        Method {version}. The score of a repository is the share of applicable points it earns, out
        of 100. The profile score is the weighted average over all scored repositories.
      </p>

      <h2>Principles</h2>
      <ul>
        {principles.map((principle) => (
          <li key={principle}>{principle}</li>
        ))}
      </ul>

      {categories.map(({ category, points }) => (
        <section key={category} aria-labelledby={`cat-${category}`}>
          <h2 id={`cat-${category}`}>
            {CATEGORY_LABELS[category]} ({points} points)
          </h2>
          {rules
            .filter((rule) => rule.category === category)
            .map((rule) => (
              <div key={rule.id} className="method-rule">
                <h3>
                  {rule.title} <span className="tag">{rule.maxPoints} points</span>
                </h3>
                <dl>
                  <dt>How it is checked</dt>
                  <dd>{rule.method}</dd>
                  <dt>Where it can be wrong</dt>
                  <dd>{rule.limitation}</dd>
                </dl>
              </div>
            ))}
        </section>
      ))}

      <h2>Limits of this score</h2>
      <ul>
        {limitations.map((limitation) => (
          <li key={limitation}>{limitation}</li>
        ))}
      </ul>
    </article>
  );
}
