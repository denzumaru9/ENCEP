import { loadBackgroundWorkerConfig } from './config.js';
import { disconnectDb, getDb } from './services/db-service.js';
import { BackgroundTaskWorker } from './services/background-task-worker.js';
import { InMemoryBackgroundTaskMetrics } from './services/background-task-metrics.js';
import { installStartupSignalLatch } from './services/startup-signal-latch.js';

async function main() {
  const signalLatch = installStartupSignalLatch();

  const config = loadBackgroundWorkerConfig();
  const db = getDb();
  await db.$queryRaw`SELECT 1`;
  console.log('[AIComp] Background worker database connection ready');

  const metrics = new InMemoryBackgroundTaskMetrics();
  const worker = new BackgroundTaskWorker(db, config.AICOMP_BACKGROUND_WORKER_ID
    || `worker-${process.pid}`, metrics);
  worker.start();

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[AIComp] Background worker received ${signal}; draining...`);
    const timeout = setTimeout(() => process.exit(1), 30_000);
    try {
      await worker.stop();
      await disconnectDb();
      clearTimeout(timeout);
      process.exit(0);
    } catch (error) {
      console.error('[AIComp] Background worker shutdown failed:', error);
      process.exit(1);
    }
  };

  const startupSignal = signalLatch.activate((signal) => void shutdown(signal));
  if (startupSignal) void shutdown(startupSignal);
}

main().catch(async (error) => {
  console.error('[AIComp] Background worker failed to start:', error);
  await disconnectDb().catch(() => undefined);
  process.exit(1);
});
