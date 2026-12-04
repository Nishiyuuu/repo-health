import { describeFailure, formatTime } from '../format.js';
import type { ProgressEvent } from '../api.js';

type Props = {
  event: Pick<ProgressEvent, 'status' | 'progress' | 'resumeAt' | 'errorCode'>;
  login: string | null;
  onRetry: () => void;
  retrying: boolean;
};

export function ProgressPanel({ event, login, onRetry, retrying }: Props) {
  const { status, progress, resumeAt, errorCode } = event;
  const { finished, planned } = progress;
  const known = planned !== null && planned > 0;
  const percent = known ? Math.min(100, Math.round((finished / planned) * 100)) : 0;

  if (status === 'failed') {
    return (
      <div className="alert" role="alert">
        <h2>The analysis failed</h2>
        <p>{describeFailure(errorCode)}</p>
        <p className="hint">
          {login === null ? '' : `Account: ${login}. `}
          Nothing was saved as a result. You can try again.
        </p>
        <p className="hint">
          <button className="btn btn-quiet" type="button" onClick={onRetry} disabled={retrying}>
            {retrying ? 'Starting…' : 'Try again'}
          </button>
        </p>
      </div>
    );
  }

  if (status === 'waiting_rate_limit') {
    return (
      <div className="alert alert-wait" role="status">
        <h2>Waiting for GitHub</h2>
        <p>
          GitHub limits how many requests this service can make.{' '}
          {resumeAt === null
            ? 'The analysis continues as soon as the limit resets.'
            : `The analysis continues at ${formatTime(resumeAt)}.`}{' '}
          You can leave this page open or come back later.
        </p>
      </div>
    );
  }

  return (
    <div className="progress-box" role="status" aria-live="polite">
      <h2>{status === 'queued' ? 'Waiting for a free worker' : 'Checking repositories'}</h2>
      <div
        className={known ? 'meter' : 'meter meter-indeterminate'}
        role={known ? 'progressbar' : undefined}
        aria-valuemin={known ? 0 : undefined}
        aria-valuemax={known ? 100 : undefined}
        aria-valuenow={known ? percent : undefined}
        aria-label={known ? 'Repositories checked' : undefined}
      >
        <span style={known ? { width: `${percent}%` } : undefined} />
      </div>
      <p className="hint">
        {known
          ? `${finished} of ${planned} repositories checked.`
          : 'Listing the repositories of this account.'}
      </p>
    </div>
  );
}
