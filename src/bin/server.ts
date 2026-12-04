import { buildApp } from '../api/app.js';
import { createRuntime } from './runtime.js';

const { config, db, github, metrics, log } = await createRuntime();
const app = await buildApp({
  db,
  github,
  config,
  metrics,
  rateLimitThreshold: config.rateLimitThreshold,
  ...(config.webDir === undefined ? {} : { webDir: config.webDir }),
});

async function shutdown(signal: string): Promise<void> {
  log('info', 'shutting down', { signal });
  await app.close();
  await db.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: config.port, host: '0.0.0.0' });
log('info', 'server started', {
  port: config.port,
  githubAuth: config.githubToken === undefined ? 'anonymous' : 'token',
});
