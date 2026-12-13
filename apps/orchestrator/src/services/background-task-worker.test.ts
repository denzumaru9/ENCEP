import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';

describe('BackgroundTaskWorker', () => {
  it('reports readiness only after a successful database polling cycle', async () => {
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-readiness');

    expect(worker.isReady()).toBe(false);
    worker.start();
    await vi.waitFor(() => expect(worker.isReady()).toBe(true));
    await worker.stop();
    expect(worker.isReady()).toBe(false);
  });

  it('claims and completes with atomic audit records and a current fencing token', async () => {
    const task = {
      id: 'task-a', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK', status: 'RUNNING',
      attempts: 1, maxAttempts: 3, leaseVersion: 1, leaseOwner: 'worker-test',
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const permission = { findUnique: vi.fn().mockResolvedValue({ granted: true }) };
    const safety = { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) };
    const creator = { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) };
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
      creatorPermission: permission,
      creatorSafetyState: safety,
      creator,
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'task-candidate', creatorId: 'creator-a',
          status: 'QUEUED', startedAt: null, leaseVersion: 0 }).mockResolvedValueOnce(task),
      },
      creatorPermission: permission,
      creatorSafetyState: safety,
      creator,
      securityAuditLog: { create: auditCreate },
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const metrics = {
      setWorkerUp: () => { throw new Error('metrics unavailable'); },
      recordWorkerSuccess: () => { throw new Error('metrics unavailable'); },
      recordClaim: () => { throw new Error('metrics unavailable'); },
      recordAttempt: () => { throw new Error('metrics unavailable'); },
      recordExecutionDuration: () => { throw new Error('metrics unavailable'); },
      recordLeaseExpiration: () => { throw new Error('metrics unavailable'); },
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test', metrics);
    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(true);
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ id: 'task-candidate', status: 'QUEUED', leaseVersion: 0 }),
      data: expect.objectContaining({ status: 'RUNNING', leaseOwner: 'worker-test', leaseVersion: { increment: 1 } }),
    }));
    expect(updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ id: 'task-a', status: 'RUNNING', leaseOwner: 'worker-test', leaseVersion: 1 }),
      data: expect.objectContaining({ status: 'SUCCEEDED' }),
    }));
    expect(auditCreate).toHaveBeenCalledTimes(2);
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });

  it('pauses rather than executing when creator_context:manage has been revoked', async () => {
    const task = { id: 'task-a', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK',
      attempts: 1, maxAttempts: 3, leaseVersion: 1, leaseOwner: 'worker-test' };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const permission = {
      findUnique: vi.fn().mockImplementation((args: {
        where: { creatorId_resource_action: { resource: string } };
      }) => Promise.resolve({ granted: args.where.creatorId_resource_action.resource !== 'creator_context' })),
    };
    const safety = { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) };
    const creator = { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) };
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
      creatorPermission: permission,
      creatorSafetyState: safety,
      creator,
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'task-a', creatorId: 'creator-a',
          status: 'QUEUED', startedAt: null, leaseVersion: 0 }).mockResolvedValueOnce(task),
      },
      creatorPermission: permission,
      creatorSafetyState: safety,
      creator,
      securityAuditLog: { create: auditCreate },
      $queryRaw: vi.fn(),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test');
    await worker.runOnce(new Date());
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'task-a', leaseVersion: 1 }),
      data: expect.objectContaining({ status: 'PAUSED', errorCode: 'PERMISSION_REVOKED' }),
    }));
    expect(auditCreate).toHaveBeenCalledTimes(2);
  });

  it('records an expired lease transition and its audit entry atomically', async () => {
    const expiredTask = { id: 'task-expired', creatorId: 'creator-a', leaseOwner: 'old-worker',
      leaseVersion: 4, attempts: 3, maxAttempts: 3 };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = { backgroundTask: { updateMany }, securityAuditLog: { create: auditCreate } };
    const db = {
      backgroundTask: { findMany: vi.fn().mockResolvedValue([expiredTask]), findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test');
    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(false);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'task-expired', leaseOwner: 'old-worker', leaseVersion: 4 }),
      data: expect.objectContaining({ status: 'FAILED', errorCode: 'WORKER_LEASE_EXPIRED_MAX_ATTEMPTS' }),
    }));
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'background_task.lease_expired', outcome: 'failed' }),
    }));
  });

  it('does not execute or audit a task when another worker wins the atomic claim', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const candidate = {
      id: 'task-contended', creatorId: 'creator-a', status: 'QUEUED', leaseVersion: 0,
      type: 'SYSTEM_HEALTH_CHECK', startedAt: null,
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(candidate),
      },
      securityAuditLog: { create: auditCreate },
      $queryRaw: vi.fn(),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-loser');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(false);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(auditCreate).not.toHaveBeenCalled();
    expect(db.backgroundTask.findFirst).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });


  it('ignores an expired-lease recovery when its fencing token is stale', async () => {
    const staleLease = {
      id: 'task-stale', creatorId: 'creator-a', leaseOwner: 'old-worker',
      leaseVersion: 2, attempts: 1, maxAttempts: 3,
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([staleLease]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-new');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(false);

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'task-stale',
        leaseOwner: 'old-worker',
        leaseVersion: 2,
      }),
    }));
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('pauses at completion when permission is revoked after the preflight check', async () => {
    const leasedTask = {
      id: 'task-revoked-during-execution', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK',
      attempts: 1, maxAttempts: 3, leaseVersion: 4, leaseOwner: 'worker-test',
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const preflightPermission = { findUnique: vi.fn().mockResolvedValue({ granted: true }) };
    const transactionPermission = {
      findUnique: vi.fn().mockImplementation((args: {
        where: { creatorId_resource_action: { resource: string } };
      }) => Promise.resolve({ granted: args.where.creatorId_resource_action.resource !== 'creator_context' })),
    };
    const safety = { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) };
    const creator = { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) };
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
      creatorPermission: transactionPermission,
      creatorSafetyState: safety,
      creator,
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn()
          .mockResolvedValueOnce({ id: leasedTask.id, creatorId: leasedTask.creatorId,
            type: leasedTask.type, status: 'QUEUED', startedAt: null, leaseVersion: 0 })
          .mockResolvedValueOnce(leasedTask),
      },
      creatorPermission: preflightPermission,
      creatorSafetyState: safety,
      creator,
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(true);

    expect(preflightPermission.findUnique).toHaveBeenCalledTimes(2);
    expect(transactionPermission.findUnique).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        id: leasedTask.id,
        status: 'RUNNING',
        leaseOwner: 'worker-test',
        leaseVersion: 4,
      }),
      data: expect.objectContaining({
        status: 'PAUSED',
        errorCode: 'PERMISSION_REVOKED',
        leaseOwner: null,
        leaseExpiresAt: null,
        heartbeatAt: null,
      }),
    }));
    expect(auditCreate).toHaveBeenCalledTimes(2);
    expect(auditCreate).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'background_task.execution_blocked',
        outcome: 'denied',
        metadata: expect.objectContaining({
          taskId: leasedTask.id,
          leaseVersion: 4,
          reason: 'PERMISSION_REVOKED',
        }),
      }),
    }));
  });

  it('honors an emergency stop activated after the worker preflight check', async () => {
    const leasedTask = {
      id: 'task-emergency-stop-race', creatorId: 'creator-c', type: 'SYSTEM_HEALTH_CHECK',
      attempts: 1, maxAttempts: 3, leaseVersion: 7, leaseOwner: 'worker-test',
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const permission = { findUnique: vi.fn().mockResolvedValue({ granted: true }) };
    const preflightSafety = { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) };
    const transactionSafety = { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: true }) };
    const creator = { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) };
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
      creatorPermission: permission,
      creatorSafetyState: transactionSafety,
      creator,
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn()
          .mockResolvedValueOnce({ id: leasedTask.id, creatorId: leasedTask.creatorId,
            type: leasedTask.type, status: 'QUEUED', startedAt: null, leaseVersion: 0 })
          .mockResolvedValueOnce(leasedTask),
      },
      creatorPermission: permission,
      creatorSafetyState: preflightSafety,
      creator,
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(true);

    expect(preflightSafety.findUnique).toHaveBeenCalledTimes(1);
    expect(transactionSafety.findUnique).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        id: leasedTask.id,
        status: 'RUNNING',
        leaseOwner: 'worker-test',
        leaseVersion: 7,
      }),
      data: expect.objectContaining({
        status: 'PAUSED',
        errorCode: 'CREATOR_EMERGENCY_STOP',
        leaseOwner: null,
        leaseExpiresAt: null,
        heartbeatAt: null,
      }),
    }));
    expect(auditCreate).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'background_task.execution_blocked',
        outcome: 'denied',
        metadata: expect.objectContaining({
          taskId: leasedTask.id,
          leaseVersion: 7,
          reason: 'CREATOR_EMERGENCY_STOP',
        }),
      }),
    }));
  });

  it.each(['PAUSED', 'CANCELLED'] as const)(
    'does not overwrite a task externally transitioned to %s while its handler is running',
    async (externalStatus) => {
      const leasedTask = {
        id: `task-${externalStatus.toLowerCase()}`, creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK',
        attempts: 1, maxAttempts: 3, leaseVersion: 2, leaseOwner: 'worker-test',
      };
      let persistedStatus: 'RUNNING' | 'PAUSED' | 'CANCELLED' = 'RUNNING';
      let releaseExecution!: () => void;
      let markExecutionStarted!: () => void;
      const executionStarted = new Promise<void>((resolve) => { markExecutionStarted = resolve; });
      const executionGate = new Promise<void>((resolve) => { releaseExecution = resolve; });
      const updateMany = vi.fn()
        .mockResolvedValueOnce({ count: 1 }) // claim
        .mockResolvedValueOnce({ count: 0 }); // completion is fenced after pause/cancel
      const auditCreate = vi.fn().mockResolvedValue({});
      const permission = { findUnique: vi.fn().mockResolvedValue({ granted: true }) };
      const safety = { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) };
      const creator = { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) };
      const tx = {
        backgroundTask: { updateMany },
        securityAuditLog: { create: auditCreate },
        creatorPermission: permission,
        creatorSafetyState: safety,
        creator,
      };
      const db = {
        backgroundTask: {
          findMany: vi.fn().mockResolvedValue([]),
          findFirst: vi.fn()
            .mockResolvedValueOnce({ id: leasedTask.id, creatorId: leasedTask.creatorId,
              type: leasedTask.type, status: 'QUEUED', startedAt: null, leaseVersion: 1 })
            .mockResolvedValueOnce(leasedTask),
        },
        creatorPermission: permission,
        creatorSafetyState: safety,
        creator,
        $queryRaw: vi.fn(async () => {
          markExecutionStarted();
          await executionGate;
          return [{ '?column?': 1 }];
        }),
        $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      };
      const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test');
      const running = worker.runOnce();

      await executionStarted;
      // Model the committed user-facing transition while the handler is still active.
      persistedStatus = externalStatus;
      releaseExecution();
      await expect(running).resolves.toBe(true);

      expect(updateMany).toHaveBeenCalledTimes(2);
      expect(updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
        where: expect.objectContaining({
          id: leasedTask.id,
          status: 'RUNNING',
          leaseOwner: 'worker-test',
          leaseVersion: 2,
        }),
      }));
      expect(auditCreate).toHaveBeenCalledTimes(1);
      expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: 'background_task.claimed' }),
      }));
      expect(auditCreate).not.toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          action: 'background_task.succeeded',
          outcome: 'success',
        }),
      }));
      expect(persistedStatus).toBe(externalStatus);
    },
  );

});
