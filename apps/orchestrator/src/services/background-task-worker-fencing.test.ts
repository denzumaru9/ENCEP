import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';

describe('BackgroundTaskWorker fencing under lease takeover', () => {
  it('does not complete or audit work after another worker has taken the lease', async () => {
    const candidate = {
      id: 'task-takeover',
      creatorId: 'creator-a',
      type: 'SYSTEM_HEALTH_CHECK',
      status: 'QUEUED',
      startedAt: null,
      nextRunAt: new Date('2026-12-12T00:00:00.000Z'),
      leaseVersion: 6,
    };
    const leasedTask = {
      id: candidate.id,
      creatorId: candidate.creatorId,
      type: candidate.type,
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseVersion: 7,
      leaseOwner: 'worker-old',
    };
    const updateMany = vi.fn()
      .mockResolvedValueOnce({ count: 1 }) // Atomic claim by worker-old.
      .mockResolvedValueOnce({ count: 0 }); // Fencing rejects completion after takeover.
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
      creatorPermission: { findUnique: vi.fn().mockResolvedValue({ granted: true }) },
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
      creator: { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) },
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn()
          .mockResolvedValueOnce(candidate)
          .mockResolvedValueOnce(leasedTask),
      },
      creatorPermission: tx.creatorPermission,
      creatorSafetyState: tx.creatorSafetyState,
      creator: tx.creator,
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-old');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(true);

    expect(updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        id: 'task-takeover',
        status: 'RUNNING',
        leaseOwner: 'worker-old',
        leaseVersion: 7,
      }),
      data: expect.objectContaining({ status: 'SUCCEEDED' }),
    }));
    // Only the initial claim is audited. The stale completion is rejected and has no audit.
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'background_task.claimed' }),
    }));
  });

  it('does not read a replacement lease when two processes share the same worker identity', async () => {
    const candidate = {
      id: 'task-shared-worker-id', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK',
      status: 'QUEUED', startedAt: null, nextRunAt: new Date('2026-12-12T00:00:00.000Z'),
      leaseVersion: 4,
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = { backgroundTask: { updateMany }, securityAuditLog: { create: auditCreate } };
    const findFirst = vi.fn().mockResolvedValueOnce(candidate).mockResolvedValueOnce(null);
    const db = {
      backgroundTask: { findMany: vi.fn().mockResolvedValue([]), findFirst },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      $queryRaw: vi.fn(),
      creatorPermission: { findUnique: vi.fn() },
      creatorSafetyState: { findUnique: vi.fn() },
      creator: { findUnique: vi.fn() },
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-shared');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(false);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: candidate.id, leaseVersion: 4 }),
      data: expect.objectContaining({ leaseVersion: { increment: 1 } }),
    }));
    expect(findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: candidate.id, leaseOwner: 'worker-shared', leaseVersion: 5 },
    });
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(db.creatorPermission.findUnique).not.toHaveBeenCalled();
  });

});

describe('BackgroundTaskWorker lease heartbeat', () => {
  it('renews only the current unexpired lease and audits the heartbeat atomically', async () => {
    const task = {
      id: 'task-heartbeat', creatorId: 'creator-a', leaseOwner: 'worker-a',
      leaseVersion: 8, attempts: 1, maxAttempts: 3,
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const db = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>, options: unknown) => {
        expect(options).toEqual({ isolationLevel: 'Serializable' });
        return callback(tx);
      }),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-a');
    const renew = (worker as unknown as {
      renewLease: (value: typeof task) => Promise<boolean>;
    }).renewLease.bind(worker);

    await expect(renew(task)).resolves.toBe(true);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: task.id, creatorId: task.creatorId, status: 'RUNNING',
        leaseOwner: task.leaseOwner, leaseVersion: task.leaseVersion,
        leaseExpiresAt: expect.objectContaining({ gt: expect.any(Date) }),
      }),
      data: expect.objectContaining({
        heartbeatAt: expect.any(Date),
        leaseExpiresAt: expect.any(Date),
      }),
    }));
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        creatorId: task.creatorId,
        action: 'background_task.heartbeat',
        outcome: 'success',
        metadata: { taskId: task.id, leaseVersion: task.leaseVersion },
      }),
    }));
  });

  it('does not audit or renew after the fencing token has changed', async () => {
    const task = {
      id: 'task-heartbeat-stale', creatorId: 'creator-a', leaseOwner: 'worker-old',
      leaseVersion: 3, attempts: 1, maxAttempts: 3,
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const auditCreate = vi.fn();
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const db = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-old');
    const renew = (worker as unknown as {
      renewLease: (value: typeof task) => Promise<boolean>;
    }).renewLease.bind(worker);

    await expect(renew(task)).resolves.toBe(false);
    expect(auditCreate).not.toHaveBeenCalled();
  });
});

describe('BackgroundTaskWorker long-running lease guard', () => {
  it('renews a lease while an operation is still pending', async () => {
    vi.useFakeTimers();
    try {
      const worker = new BackgroundTaskWorker({} as PrismaClient, 'worker-heartbeat');
      const renew = vi.spyOn(worker as unknown as { renewLease: (task: unknown) => Promise<boolean> }, 'renewLease')
        .mockResolvedValue(true);
      let finish!: (value: string) => void;
      const operation = new Promise<string>((resolve) => { finish = resolve; });
      const run = (worker as unknown as {
        withLeaseHeartbeat: <T>(task: unknown, operation: () => Promise<T>) =>
          Promise<{ leaseValid: boolean; result: T }>;
      }).withLeaseHeartbeat({ id: 'task-long', creatorId: 'creator-a', leaseOwner: 'worker-heartbeat',
        leaseVersion: 2, attempts: 1, maxAttempts: 3 }, () => operation);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(renew).toHaveBeenCalledTimes(1);
      finish('finished');
      await expect(run).resolves.toEqual({ leaseValid: true, result: 'finished' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for an in-flight heartbeat before deciding the lease is valid', async () => {
    vi.useFakeTimers();
    try {
      const worker = new BackgroundTaskWorker({} as PrismaClient, 'worker-heartbeat');
      let finishRenewal!: (renewed: boolean) => void;
      const renew = vi.spyOn(worker as unknown as { renewLease: (task: unknown) => Promise<boolean> }, 'renewLease')
        .mockImplementation(() => new Promise<boolean>((resolve) => { finishRenewal = resolve; }));
      let finishOperation!: () => void;
      const operation = new Promise<void>((resolve) => { finishOperation = resolve; });
      let settled = false;
      const run = (worker as unknown as {
        withLeaseHeartbeat: <T>(task: unknown, operation: () => Promise<T>) =>
          Promise<{ leaseValid: boolean; result: T }>;
      }).withLeaseHeartbeat({ id: 'task-heartbeat-race', creatorId: 'creator-a',
        leaseOwner: 'worker-heartbeat', leaseVersion: 6, attempts: 1, maxAttempts: 3 },
      () => operation).then((value) => { settled = true; return value; });

      await vi.advanceTimersByTimeAsync(10_000);
      expect(renew).toHaveBeenCalledTimes(1);
      finishOperation();
      await Promise.resolve();
      expect(settled).toBe(false);
      finishRenewal(false);
      await expect(run).resolves.toEqual({ leaseValid: false, result: undefined });
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks an operation lease-invalid when heartbeat renewal loses its fence', async () => {
    vi.useFakeTimers();
    try {
      const worker = new BackgroundTaskWorker({} as PrismaClient, 'worker-heartbeat');
      const renew = vi.spyOn(worker as unknown as { renewLease: (task: unknown) => Promise<boolean> }, 'renewLease')
        .mockResolvedValue(false);
      let finish!: () => void;
      const operation = new Promise<void>((resolve) => { finish = resolve; });
      const run = (worker as unknown as {
        withLeaseHeartbeat: <T>(task: unknown, operation: () => Promise<T>) =>
          Promise<{ leaseValid: boolean; result: T }>;
      }).withLeaseHeartbeat({ id: 'task-lost', creatorId: 'creator-a', leaseOwner: 'worker-heartbeat',
        leaseVersion: 5, attempts: 1, maxAttempts: 3 }, () => operation);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(renew).toHaveBeenCalledTimes(1);
      finish();
      await expect(run).resolves.toEqual({ leaseValid: false, result: undefined });
    } finally {
      vi.useRealTimers();
    }
  });
});
