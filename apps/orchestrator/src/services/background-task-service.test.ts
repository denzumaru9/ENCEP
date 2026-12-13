import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskService } from './background-task-service.js';

describe('BackgroundTaskService', () => {
  it('creates a durable, bounded task with idempotency and an audit record', async () => {
    const created = { id: 'task-a', creatorId: 'creator-a', status: 'QUEUED' };
    const tx = {
      backgroundTask: { create: vi.fn().mockResolvedValue(created) },
      securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const db = {
      backgroundTask: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>, options: unknown) => {
        expect(options).toEqual({ isolationLevel: 'Serializable' });
        return callback(tx);
      }),
    };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);
    const result = await service.create('creator-a', { type: 'SYSTEM_HEALTH_CHECK', title: 'Pemeriksaan sistem' }, 'health-check-001');
    expect(result).toEqual({ task: created, replayed: false });
    expect(tx.backgroundTask.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', status: 'QUEUED', maxAttempts: 3 }),
    }));
    expect(tx.securityAuditLog.create).toHaveBeenCalled();
  });

  it('replays an existing idempotency key without duplicating a task', async () => {
    const existing = { id: 'task-a', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK', title: 'Check', runAt: new Date() };
    const db = { backgroundTask: { findFirst: vi.fn().mockResolvedValue(existing) }, $transaction: vi.fn() };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', { type: 'SYSTEM_HEALTH_CHECK', title: 'Check' }, 'health-check-001'))
      .resolves.toEqual({ task: existing, replayed: true });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('rejects reuse of an idempotency key with a different request', async () => {
    const existing = {
      id: 'task-original', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK',
      title: 'Original title', runAt: new Date('2026-12-12T00:00:00.000Z'),
    };
    const db = { backgroundTask: { findFirst: vi.fn().mockResolvedValue(existing) }, $transaction: vi.fn() };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);

    await expect(service.create('creator-a', {
      type: 'SYSTEM_HEALTH_CHECK', title: 'Different title',
    }, 'health-check-001')).rejects.toMatchObject({ statusCode: 409 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('replays a concurrent create after the unique idempotency constraint wins', async () => {
    const committed = { id: 'task-race', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK', title: 'Check', runAt: new Date() };
    const db = {
      backgroundTask: { findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(committed) },
      $transaction: vi.fn().mockRejectedValue(Object.assign(new Error('Unique constraint'), { code: 'P2002' })),
    };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', { type: 'SYSTEM_HEALTH_CHECK', title: 'Check' }, 'health-check-race'))
      .resolves.toEqual({ task: committed, replayed: true });
    expect(db.backgroundTask.findFirst).toHaveBeenCalledTimes(2);
  });

  it('rejects arbitrary task types and unknown fields', async () => {
    const service = new BackgroundTaskService({ backgroundTask: { findFirst: vi.fn() } } as unknown as PrismaClient);
    await expect(service.create('creator-a', { type: 'RUN_SHELL', title: 'No' }, 'health-check-001'))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(service.create('creator-a', { type: 'SYSTEM_HEALTH_CHECK', title: 'Check', command: 'whoami' }, 'health-check-001'))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses to resume a paused task after its configured retry budget is exhausted', async () => {
    const updateMany = vi.fn();
    const auditCreate = vi.fn();
    const tx = {
      backgroundTask: { findFirst: vi.fn().mockResolvedValue({ attempts: 1, maxAttempts: 1 }), updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const db = { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);

    await expect(service.resume('creator-a', 'task-exhausted')).rejects.toMatchObject({ statusCode: 409 });
    expect(updateMany).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('resumes a paused task only while its own retry budget remains', async () => {
    const resumed = { id: 'task-retry', creatorId: 'creator-a', status: 'QUEUED' };
    const findFirst = vi.fn()
      .mockResolvedValueOnce({ attempts: 1, maxAttempts: 3 })
      .mockResolvedValueOnce(resumed);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { findFirst, updateMany },
      securityAuditLog: { create: auditCreate },
    };
    const db = { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>, options: unknown) => {
      expect(options).toEqual({ isolationLevel: 'Serializable' });
      return callback(tx);
    }) };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);

    await expect(service.resume('creator-a', 'task-retry')).resolves.toEqual(resumed);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'task-retry', creatorId: 'creator-a', status: 'PAUSED', attempts: 1, maxAttempts: 3 },
      data: expect.objectContaining({ status: 'QUEUED', errorCode: null }),
    }));
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'background_task.resume', outcome: 'success' }),
    }));
  });

  it.each(['Z', '+00:00'])('accepts a valid ISO date-time with timezone %s', async (timezone) => {
    const runAt = new Date(Date.now() + 60 * 60 * 1000).toISOString().replace('Z', timezone);
    const created = { id: 'task-valid-date', creatorId: 'creator-a', status: 'QUEUED' };
    const tx = {
      backgroundTask: { create: vi.fn().mockResolvedValue(created) },
      securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const db = {
      backgroundTask: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);

    await expect(service.create('creator-a', {
      type: 'SYSTEM_HEALTH_CHECK', title: 'Valid schedule', runAt,
    }, 'health-check-valid')).resolves.toEqual({ task: created, replayed: false });
    expect(tx.backgroundTask.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ runAt: new Date(runAt) }),
    }));
  });

  it('rejects invalid or excessively distant schedules before database access', async () => {
    const findFirst = vi.fn();
    const db = { backgroundTask: { findFirst }, $transaction: vi.fn() };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);

    const tooEarly = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const tooLate = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString();
    for (const runAt of ['not-a-date', '2026-12-12', 'December 12, 2026', '2026-02-30T12:00:00Z', '2026-12-12T25:00:00Z', '2026-12-12T12:00:00+24:00', '2026-12-12T12:00:00+01:60', tooEarly, tooLate]) {
      await expect(service.create('creator-a', {
        type: 'SYSTEM_HEALTH_CHECK', title: 'Check', runAt,
      }, 'health-check-schedule')).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(findFirst).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('bounds list pagination and always scopes results to the authenticated Creator', async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: 'task-a', creatorId: 'creator-a' }]);
    const service = new BackgroundTaskService({
      backgroundTask: { findMany },
    } as unknown as PrismaClient);

    await expect(service.list('creator-a', 50)).resolves.toEqual([{ id: 'task-a', creatorId: 'creator-a' }]);
    expect(findMany).toHaveBeenCalledWith({
      where: { creatorId: 'creator-a' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    for (const invalidLimit of [0, -1, 51, 1.5, Number.NaN]) {
      await expect(service.list('creator-a', invalidLimit)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('rejects blank idempotency keys and non-string schedule values before database access', async () => {
    const findFirst = vi.fn();
    const db = { backgroundTask: { findFirst }, $transaction: vi.fn() };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);

    for (const key of ['        ', 'short']) {
      await expect(service.create('creator-a', {
        type: 'SYSTEM_HEALTH_CHECK', title: 'Check',
      }, key)).rejects.toMatchObject({ statusCode: 400 });
    }
    for (const runAt of [123, {}, [], null, '   ']) {
      await expect(service.create('creator-a', {
        type: 'SYSTEM_HEALTH_CHECK', title: 'Check', runAt,
      }, 'health-check-schedule')).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(findFirst).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('does not expose another Creator task', async () => {
    const db = { backgroundTask: { findFirst: vi.fn().mockResolvedValue(null) } };
    const service = new BackgroundTaskService(db as unknown as PrismaClient);
    await expect(service.get('creator-a', 'task-b')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.backgroundTask.findFirst).toHaveBeenCalledWith({ where: { id: 'task-b', creatorId: 'creator-a' } });
  });
});
