import { createBackend, type Backend } from './backend.js';

const LATENCY_MS = 120;

// An EventSource that asks the stand-in backend for progress, like the real stream does.
class DemoEventSource extends EventTarget {
  readonly url: string;
  private timer: number | undefined;
  private last = '';

  constructor(url: string, backend: Backend) {
    super();
    this.url = url;

    const id = decodeURIComponent(/\/analyses\/([^/]+)\/events/.exec(url)?.[1] ?? '');
    const send = () => {
      const event = backend.progressOf(id) as { status: string } | null;
      const data = JSON.stringify(event);

      if (event !== null && data !== this.last) {
        this.last = data;
        this.dispatchEvent(new MessageEvent('progress', { data }));
      }

      if (event === null || event.status === 'done' || event.status === 'failed') {
        this.close();
      }
    };

    this.timer = window.setInterval(send, 400);
    window.setTimeout(send, 50);
  }

  close(): void {
    window.clearInterval(this.timer);
  }
}

export function installDemoBackend(): void {
  const backend = createBackend();
  const realFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (!url.startsWith('/api/')) {
      return realFetch(input, init);
    }

    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const reply = backend.handle(init?.method ?? 'GET', url, body);

    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));

    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    });
  };

  window.EventSource = class extends DemoEventSource {
    constructor(url: string | URL) {
      super(String(url), backend);
    }
  } as unknown as typeof EventSource;
}
