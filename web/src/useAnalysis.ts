import { useCallback, useEffect, useState } from 'react';
import { getSummary, ProgressEventSchema, type ProgressEvent } from './api.js';
import { useAsync } from './useAsync.js';

const ACTIVE = ['queued', 'running', 'waiting_rate_limit'];

// The summary of one analysis. While it is still running, a progress stream keeps `live` up to
// date and the summary is fetched again once the analysis has finished or failed.
export function useAnalysis(id: string) {
  const [live, setLive] = useState<ProgressEvent | null>(null);
  const load = useCallback(() => getSummary(id), [id]);
  const { state: summary, reload } = useAsync(load);
  const active = summary.status === 'ready' && ACTIVE.includes(summary.data.status);

  useEffect(() => {
    if (!active) {
      return;
    }

    const source = new EventSource(`/api/analyses/${encodeURIComponent(id)}/events`);

    source.addEventListener('progress', (message) => {
      let parsed;

      try {
        parsed = ProgressEventSchema.safeParse(JSON.parse((message as MessageEvent<string>).data));
      } catch {
        return;
      }

      if (!parsed.success) {
        return;
      }

      setLive(parsed.data);

      if (parsed.data.status === 'done' || parsed.data.status === 'failed') {
        source.close();
        reload();
      }
    });

    return () => {
      source.close();
    };
  }, [active, id, reload]);

  return { summary, live };
}
