import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';

describe('BackgroundTaskWorker shutdown', () => {
  it('waits for the active task to finish and does not start another iteration', async () => {
    const task = {
      id: 'task-shutdown', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK',
      status: 'RUNNING', attempts: 1, maxAttempts: 3,
      leaseVersion: 1, leaseOwner: 'worker-shutdown',
    };
    const candidate = {
      ...task, status: 'QUEUED', leaseVersion: 0, startedAt: null,
      nextRunAt: new Date(Date.now() - 1), createdAt: new Date(),
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const creatorPermission = { findUnique: vi.fn().mockResolvedValue({ granted: true }) };
    const creatorSafetyState = { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) };
    const creator = { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) };
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
      creatorPermission,
      creatorSafetyState,
      creator,
    };
    let releaseExecution!: () => void;
    let markExecutionStarted!: () => void;
    const executionStarted = new Promise<void>((resolve) => { markExecutionStarted = resolve; });
    const executionGate = new Promise<void>((resolve) => { releaseExecution = resolve; });
    const findFirst = vi.fn()
      .mockResolvedValueOnce(candidate)
      .mockResolvedValueOnce(task);
    const db = {
      backgroundTask: { findMany: vi.fn().mockResolvedValue([]), findFirst },
      creatorPermission: { findUnique: vi.fn().mockResolvedValue({ granted: true }) },
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
      creator: { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) },
      $queryRaw: vi.fn(async () => {
        markExecutionStarted();
        await executionGate;
        return [{ '?column?': 1 }];
      }),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const workerState: boolean[] = [];
    const metrics = {
      setWorkerUp: (up: boolean) => { workerState.push(up); },
      recordWorkerSuccess: vi.fn(),
      recordClaim: vi.fn(),
      recordAttempt: vi.fn(),
      recordExecutionDuration: vi.fn(),
      recordLeaseExpiration: vi.fn(),
    };
    const worker = new BackgroundTaskWorker(
      db as unknown as PrismaClient,
      'worker-shutdown',
      metrics,
    );

    worker.start();
    await executionStarted;

    let stopped = false;
    const stopping = worker.stop().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);

    releaseExecution();
    await stopping;

    expect(stopped).toBe(true);
    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(auditCreate).toHaveBeenCalledTimes(2);
    expect(workerState).toEqual([true, false]);
  });
});
