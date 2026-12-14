import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { PrismaAgentRepository } from './prisma-agent-repository.js';

describe('PrismaAgentRepository', () => {
  it('marks one agent idle and clears its session/task assignment', async () => {
    const update = vi.fn().mockResolvedValue({});
    const repository = new PrismaAgentRepository({
      agent: { update },
    } as unknown as Pick<PrismaClient, 'agent'>);

    await repository.setIdle('backend-engineer');

    expect(update).toHaveBeenCalledWith({
      where: { configId: 'backend-engineer' },
      data: { status: 'IDLE', sessionId: null, taskId: null },
    });
  });

  it('returns only the status projection needed by realtime clients', async () => {
    const rows = [
      { configId: 'backend-engineer', status: 'IDLE' },
      { configId: 'frontend-engineer', status: 'WORKING' },
    ];
    const findMany = vi.fn().mockResolvedValue(rows);
    const repository = new PrismaAgentRepository({
      agent: { findMany },
    } as unknown as Pick<PrismaClient, 'agent'>);

    await expect(repository.listStatusSnapshots()).resolves.toEqual(rows);
    expect(findMany).toHaveBeenCalledWith({
      select: { configId: true, status: true },
    });
  });

  it('resets all agents and clears stale assignments during startup', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 3 });
    const repository = new PrismaAgentRepository({
      agent: { updateMany },
    } as unknown as Pick<PrismaClient, 'agent'>);

    await repository.resetAllOffline();

    expect(updateMany).toHaveBeenCalledWith({
      data: { status: 'OFFLINE', sessionId: null, taskId: null },
    });
  });

  it('upserts agent display metadata without overwriting existing metadata', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const repository = new PrismaAgentRepository({
      agent: { upsert },
    } as unknown as Pick<PrismaClient, 'agent'>);
    const agent = {
      configId: 'backend-engineer',
      name: 'Backend Engineer',
      role: 'Backend development',
      icon: 'server',
    };

    await repository.upsertMetadata(agent);

    expect(upsert).toHaveBeenCalledWith({
      where: { configId: 'backend-engineer' },
      update: { status: 'IDLE' },
      create: { ...agent, status: 'IDLE' },
    });
  });

  it('upserts hook-driven lifecycle status while preserving agent display metadata', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const repository = new PrismaAgentRepository({
      agent: { upsert },
    } as unknown as Pick<PrismaClient, 'agent'>);
    const agent = {
      configId: 'backend-engineer',
      name: 'Backend Engineer',
      role: 'Backend development',
      icon: 'server',
    };

    await repository.upsertStatus(agent, 'THINKING');

    expect(upsert).toHaveBeenCalledWith({
      where: { configId: 'backend-engineer' },
      update: { status: 'THINKING' },
      create: { ...agent, status: 'THINKING' },
    });
  });
});
