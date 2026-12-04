import { useCallback, useEffect, useState } from 'react';
import { ApiError } from './api.js';

export type Loaded<T> =
  { status: 'loading' } | { status: 'error'; error: ApiError } | { status: 'ready'; data: T };

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError(0, 'UNKNOWN', 'Something went wrong. Try again in a moment.');
}

// Runs `load` whenever its identity changes (wrap it in useCallback). The last result stays on
// screen while the next one loads, so a refresh does not flash an empty page. A component that
// must start from scratch for a new input should be remounted with a `key`.
export function useAsync<T>(load: () => Promise<T>): { state: Loaded<T>; reload: () => void } {
  const [settled, setSettled] = useState<Loaded<T>>({ status: 'loading' });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((current) => current + 1), []);

  useEffect(() => {
    let cancelled = false;

    load().then(
      (data) => {
        if (!cancelled) {
          setSettled({ status: 'ready', data });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setSettled({ status: 'error', error: toApiError(error) });
        }
      },
    );

    return () => {
      cancelled = true;
    };
    // `round` is bumped by reload() to run the same loader again.
  }, [load, round]);

  return { state: settled, reload };
}
