import { createHandlers } from '../analysis/pipeline.js';
import { Worker } from '../worker/worker.js';
import { createRuntime } from './runtime.js';

const { db, github, metrics, log } = await createRuntime();
const worker = new Worker({
  db,
  handlers: createHandlers({ db, github, metrics }),
  log,
  metrics,
});
const controller = new AbortController();

function stop(signal: string): void {
  log('info', 'worker stopping', { signal });
  controller.abort();
}

process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));

log('info', 'worker started');
await worker.run(controller.signal);
await db.end();
log('info', 'worker stopped');
