import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { PrismaSessionRepository } from './prisma-session-repository.js';

describe('PrismaSessionRepository', () => {
  it('creates or reactivates a session', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const repository = new PrismaSessionRepository({
      session: { upsert },
    } as unknown as Pick<PrismaClient, 'session'>);

    await repository.createOrActivate({ sessionId: 'session-1', projectName: 'ENCEP' });

    expect(upsert).toHaveBeenCalledWith({
      where: { sessionId: 'session-1' },
      update: { projectName: 'ENCEP', status: 'ACTIVE' },
      create: { sessionId: 'session-1', projectName: 'ENCEP', status: 'ACTIVE' },
    });
  });

  it('maps stored records and excludes stopped sessions from active listings', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      sessionId: 'session-1', projectName: 'ENCEP', status: 'IDLE',
    });
    const findMany = vi.fn().mockResolvedValue([
      { sessionId: 'session-1', projectName: 'ENCEP', status: 'IDLE' },
    ]);
    const repository = new PrismaSessionRepository({
      session: { findUnique, findMany },
    } as unknown as Pick<PrismaClient, 'session'>);

    await expect(repository.get('session-1')).resolves.toEqual({
      sessionId: 'session-1', projectName: 'ENCEP', status: 'IDLE',
    });
    await expect(repository.listActive()).resolves.toEqual([
      { sessionId: 'session-1', projectName: 'ENCEP', status: 'idle' },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { status: { not: 'STOPPED' } },
      orderBy: { lastActive: 'desc' },
      select: { sessionId: true, projectName: true, status: true },
    });
  });

  it('updates one or many session statuses without issuing an empty bulk update', async () => {
    const update = vi.fn().mockResolvedValue({});
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const repository = new PrismaSessionRepository({
      session: { update, updateMany },
    } as unknown as Pick<PrismaClient, 'session'>);

    await repository.setStatus('session-1', 'STOPPED');
    await expect(repository.setStatusesIf(['session-1', 'session-2'], 'ACTIVE', 'IDLE')).resolves.toBe(2);
    await expect(repository.setStatusesIf([], 'ACTIVE', 'IDLE')).resolves.toBe(0);

    expect(update).toHaveBeenCalledWith({
      where: { sessionId: 'session-1' }, data: { status: 'STOPPED' },
    });
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { sessionId: { in: ['session-1', 'session-2'] }, status: 'ACTIVE' },
      data: { status: 'IDLE' },
    });
  });

  it('recovers sessions left active by an unclean shutdown', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const repository = new PrismaSessionRepository({
      session: { updateMany },
    } as unknown as Pick<PrismaClient, 'session'>);

    await expect(repository.recoverActiveSessions()).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: { status: 'ACTIVE' },
      data: { status: 'IDLE' },
    });
  });
});
