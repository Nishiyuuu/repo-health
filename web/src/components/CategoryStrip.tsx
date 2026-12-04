import type { Summary } from '../api.js';
import { CATEGORY_LABELS, formatScore, toneOf } from '../format.js';

export function CategoryStrip({ categories }: { categories: Summary['categories'] }) {
  if (categories.length === 0) {
    return null;
  }

  return (
    <ul className="strip" aria-label="Score by category">
      {categories.map(({ category, score }) => (
        <li key={category} className="strip-item">
          <span className="strip-name">{CATEGORY_LABELS[category]}</span>
          <span className={`strip-score tone-${toneOf(score)}`}>
            {formatScore(score)}
            <span className="visually-hidden">
              {score === null ? ' (not applicable)' : ' out of 100'}
            </span>
          </span>
          <span className={`strip-bar tone-${toneOf(score)}`} aria-hidden="true">
            <span style={{ width: `${score ?? 0}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
