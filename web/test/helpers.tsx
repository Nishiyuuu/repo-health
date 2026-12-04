import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import { App } from '../src/App.js';

type Handler = unknown | ((request: { url: URL; init?: RequestInit }) => Response | unknown);

// Answers fetch by path. A value is sent as JSON with status 200; a Response is sent as is.
export function mockApi(routes: Record<string, Handler>) {
  const calls: { path: string; init?: RequestInit }[] = [];

  const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    calls.push({ path: url.pathname + url.search, ...(init === undefined ? {} : { init }) });

    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    const handler = routes[key];

    if (handler === undefined) {
      return new Response(
        JSON.stringify({ error: { code: 'NOT_FOUND', message: `No mock for ${key}` } }),
        {
          status: 404,
        },
      );
    }

    const answer =
      typeof handler === 'function'
        ? handler({ url, ...(init === undefined ? {} : { init }) })
        : handler;

    return answer instanceof Response
      ? answer
      : new Response(JSON.stringify(answer), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
  });

  vi.stubGlobal('fetch', fetchFn);

  return { fetchFn, calls };
}

export function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), { status });
}

export function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

export function renderRoute(path: string, pattern: string, element: React.ReactElement) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={pattern} element={element} />
        <Route path="*" element={<p>elsewhere</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

type Listener = (message: { data: string }) => void;

// A stand-in for EventSource that lets a test push progress events.
export class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly url: string;
  closed = false;
  private listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, data: unknown) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: typeof data === 'string' ? data : JSON.stringify(data) });
    }
  }

  static reset() {
    FakeEventSource.instances = [];
  }
}
