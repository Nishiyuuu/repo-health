import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import pg from 'pg';

// Starts everything that a browser test needs, in order, and stops it together:
// a fake GitHub, the API (which also serves the built web app) and the worker.

const GITHUB_PORT = '4010';
const API_PORT = '3100';

function databaseUrl(): string {
  const explicit = process.env.E2E_DATABASE_URL;

  if (explicit !== undefined) {
    return explicit;
  }

  const base = process.env.DATABASE_URL;

  if (base === undefined) {
    throw new Error('Set E2E_DATABASE_URL or DATABASE_URL');
  }

  const url = new URL(base);
  url.pathname = `${url.pathname}_e2e`;

  return url.toString();
}

// The database is emptied on every run, so it has to be one that is made for this.
async function prepareDatabase(connectionString: string): Promise<void> {
  const url = new URL(connectionString);
  const name = decodeURIComponent(url.pathname.slice(1));

  if (!name.endsWith('_e2e')) {
    throw new Error(`Refusing to reset the database "${name}": its name must end with _e2e`);
  }

  const admin = new URL(connectionString);
  admin.pathname = '/postgres';
  const adminClient = new pg.Client({ connectionString: admin.toString() });
  await adminClient.connect();
  const exists = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);

  if (exists.rowCount === 0) {
    await adminClient.query(`CREATE DATABASE "${name}"`);
  }

  await adminClient.end();

  const client = new pg.Client({ connectionString });
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.end();
}

const children: ChildProcess[] = [];

function start(command: string, args: string[], env: Record<string, string>): ChildProcess {
  const child = spawn(command, args, {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  children.push(child);

  return child;
}

async function waitFor(url: string): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (children.some((child) => child.exitCode !== null)) {
      throw new Error('A process of the stack stopped before it was ready');
    }

    try {
      const response = await fetch(url);

      if (response.ok) {
        return;
      }
    } catch {
      // not up yet
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`${url} did not come up`);
}

function stopAll(): void {
  for (const child of children) {
    child.kill('SIGTERM');
  }
}

process.on('SIGTERM', () => {
  stopAll();
  process.exit(0);
});
process.on('SIGINT', () => {
  stopAll();
  process.exit(0);
});

if (!existsSync('web/dist/index.html')) {
  throw new Error('Build the web app first: npm run build:web');
}

const connectionString = databaseUrl();
await prepareDatabase(connectionString);

start('npx', ['tsx', 'e2e/fake-github.ts'], { FAKE_GITHUB_PORT: GITHUB_PORT });
await waitFor(`http://127.0.0.1:${GITHUB_PORT}/__health`);

const shared = {
  DATABASE_URL: connectionString,
  GITHUB_API_URL: `http://127.0.0.1:${GITHUB_PORT}`,
  GITHUB_TOKEN: '',
  RATE_LIMIT_THRESHOLD: '10',
};

start('npx', ['tsx', 'src/bin/server.ts'], {
  ...shared,
  PORT: API_PORT,
  WEB_DIR: 'web/dist',
  FRONTEND_ORIGIN: `http://127.0.0.1:${API_PORT}`,
});
await waitFor(`http://127.0.0.1:${API_PORT}/health`);

start('npx', ['tsx', 'src/bin/worker.ts'], shared);

for (const child of children) {
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      stopAll();
      process.exit(code);
    }
  });
}

console.log('e2e stack is ready');
await new Promise(() => undefined);
