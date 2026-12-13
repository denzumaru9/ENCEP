import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';

describe('BackgroundTaskWorker crash recovery', () => {
  it('reschedules an expired in-flight task for retry and atomically records recovery', async () => {
    const expiredTask = {
      id: 'task-crashed-worker',
      creatorId: 'creator-a',
      leaseOwner: 'worker-that-crashed',
      leaseVersion: 9,
      attempts: 1,
      maxAttempts: 3,
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([expiredTask]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'replacement-worker');
    const now = new Date('2026-12-12T00:00:00.000Z');

    await expect(worker.runOnce(now)).resolves.toBe(false);

    expect(db.backgroundTask.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'RUNNING', leaseExpiresAt: { lte: now } },
    }));
    expect(db.backgroundTask.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: { in: ['QUEUED', 'RETRY_WAIT'] }, nextRunAt: { lte: now } }),
    }));
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: expiredTask.id,
        creatorId: expiredTask.creatorId,
        status: 'RUNNING',
        leaseOwner: 'worker-that-crashed',
        leaseVersion: 9,
        leaseExpiresAt: { lte: now },
      }),
      data: expect.objectContaining({
        status: 'RETRY_WAIT',
        leaseOwner: null,
        leaseExpiresAt: null,
        heartbeatAt: null,
        errorCode: 'WORKER_LEASE_EXPIRED',
      }),
    }));
    const transition = updateMany.mock.calls[0][0];
    expect(transition.data.nextRunAt).toEqual(new Date(now.getTime() + 2_000));
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        creatorId: 'creator-a',
        action: 'background_task.lease_expired',
        outcome: 'retry_scheduled',
        metadata: expect.objectContaining({
          taskId: expiredTask.id,
          leaseVersion: 9,
          attempt: 1,
          maxAttempts: 3,
        }),
      }),
    }));
  });
  it('marks an expired task failed when its retry budget is exhausted', async () => {
    const expiredTask = {
      id: 'task-retry-budget-exhausted',
      creatorId: 'creator-b',
      leaseOwner: 'worker-that-crashed',
      leaseVersion: 12,
      attempts: 3,
      maxAttempts: 3,
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([expiredTask]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'replacement-worker');
    const now = new Date('2026-12-12T00:00:00.000Z');

    await expect(worker.runOnce(now)).resolves.toBe(false);

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: expiredTask.id,
        creatorId: expiredTask.creatorId,
        status: 'RUNNING',
        leaseOwner: 'worker-that-crashed',
        leaseVersion: 12,
      }),
      data: expect.objectContaining({
        status: 'FAILED',
        completedAt: now,
        leaseOwner: null,
        leaseExpiresAt: null,
        heartbeatAt: null,
        errorCode: 'WORKER_LEASE_EXPIRED_MAX_ATTEMPTS',
      }),
    }));
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        creatorId: 'creator-b',
        action: 'background_task.lease_expired',
        outcome: 'failed',
        metadata: expect.objectContaining({
          taskId: expiredTask.id,
          leaseVersion: 12,
          attempt: 3,
          maxAttempts: 3,
        }),
      }),
    }));
  });

});
