import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';
import { InMemoryBackgroundTaskMetrics } from './background-task-metrics.js';

const task = {
  id: 'task-fault-injection',
  creatorId: 'creator-fault',
  leaseOwner: 'worker-fault',
  leaseVersion: 11,
  attempts: 1,
  maxAttempts: 3,
};

describe('BackgroundTaskWorker fault handling', () => {
  it('rejects completion after a database interruption and accepts a later recovered renewal', async () => {
    vi.useFakeTimers();
    try {
      const worker = new BackgroundTaskWorker({} as PrismaClient, 'worker-fault');
      const renew = vi.spyOn(
        worker as unknown as { renewLease: (value: typeof task) => Promise<boolean> },
        'renewLease',
      ).mockRejectedValueOnce(new Error('database temporarily unavailable'))
        .mockResolvedValueOnce(true);

      const execute = async () => {
        let finish!: () => void;
        const operation = new Promise<void>((resolve) => { finish = resolve; });
        const run = (worker as unknown as {
          withLeaseHeartbeat: <T>(value: typeof task, operation: () => Promise<T>) =>
            Promise<{ leaseValid: boolean; result: T }>;
        }).withLeaseHeartbeat(task, () => operation);
        await vi.advanceTimersByTimeAsync(10_000);
        finish();
        return run;
      };

      await expect(execute()).resolves.toEqual({ leaseValid: false, result: undefined });
      await expect(execute()).resolves.toEqual({ leaseValid: true, result: undefined });
      expect(renew).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not report success when cancellation invalidates the running lease', async () => {
    vi.useFakeTimers();
    try {
      const worker = new BackgroundTaskWorker({} as PrismaClient, 'worker-fault');
      const renew = vi.spyOn(
        worker as unknown as { renewLease: (value: typeof task) => Promise<boolean> },
        'renewLease',
      ).mockResolvedValue(false);
      let finish!: () => void;
      const operation = new Promise<string>((resolve) => { finish = () => resolve('read-only check finished'); });
      const run = (worker as unknown as {
        withLeaseHeartbeat: <T>(value: typeof task, operation: () => Promise<T>) =>
          Promise<{ leaseValid: boolean; result: T }>;
      }).withLeaseHeartbeat(task, () => operation);

      await vi.advanceTimersByTimeAsync(10_000);
      finish();
      await expect(run).resolves.toEqual({ leaseValid: false, result: 'read-only check finished' });
      expect(renew).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('keeps polling after a transient database outage and stops cleanly', async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const worker = new BackgroundTaskWorker({} as PrismaClient, 'worker-fault');
      const runOnce = vi.spyOn(worker, 'runOnce')
        .mockRejectedValueOnce(new Error('database temporarily unavailable'))
        .mockResolvedValueOnce(true);

      worker.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(runOnce).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(2_000);
      expect(runOnce).toHaveBeenCalledTimes(2);

      await worker.stop();
      expect(log).toHaveBeenCalledWith(
        '[AIComp] Background worker iteration failed:',
        expect.any(Error),
      );
    } finally {
      log.mockRestore();
      vi.useRealTimers();
    }
  });


  it('waits for an active iteration before stopping and does not schedule another one', async () => {
    let finishIteration!: () => void;
    const iteration = new Promise<boolean>((resolve) => { finishIteration = () => resolve(true); });
    const metrics = new InMemoryBackgroundTaskMetrics();
    const setWorkerUp = vi.spyOn(metrics, 'setWorkerUp');
    const measuredWorker = new BackgroundTaskWorker({} as PrismaClient, 'worker-shutdown', metrics);

    const measuredRunOnce = vi.spyOn(measuredWorker, 'runOnce').mockReturnValue(iteration);
    measuredWorker.start();
    await Promise.resolve();
    expect(measuredRunOnce).toHaveBeenCalledTimes(1);

    let stopped = false;
    const stopping = measuredWorker.stop().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    expect(setWorkerUp).toHaveBeenLastCalledWith(true);

    finishIteration();
    await stopping;
    expect(stopped).toBe(true);
    expect(setWorkerUp).toHaveBeenLastCalledWith(false);
    expect(measuredRunOnce).toHaveBeenCalledTimes(1);
  });

});
