import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskService } from './background-task-service.js';

describe('BackgroundTaskService summary', () => {
  it('returns Creator-scoped task counts grouped by lifecycle status', async () => {
    const groupBy = vi.fn().mockResolvedValue([
      { status: 'QUEUED', _count: { _all: 2 } },
      { status: 'RUNNING', _count: { _all: 1 } },
      { status: 'SUCCEEDED', _count: { _all: 4 } },
      { status: 'FAILED', _count: { _all: 1 } },
    ]);
    const service = new BackgroundTaskService({ backgroundTask: { groupBy } } as unknown as PrismaClient);

    await expect(service.summary('creator-a')).resolves.toEqual({
      total: 8,
      byStatus: {
        QUEUED: 2, RUNNING: 1, RETRY_WAIT: 0, WAITING_FOR_APPROVAL: 0,
        PAUSED: 0, SUCCEEDED: 4, FAILED: 1, CANCELLED: 0,
      },
      active: 3,
      terminal: 5,
    });
    expect(groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: { creatorId: 'creator-a' },
      _count: { _all: true },
    });
  });

  it('returns a zeroed summary when the Creator has no tasks', async () => {
    const groupBy = vi.fn().mockResolvedValue([]);
    const service = new BackgroundTaskService({ backgroundTask: { groupBy } } as unknown as PrismaClient);
    await expect(service.summary('creator-empty')).resolves.toEqual({
      total: 0,
      byStatus: {
        QUEUED: 0, RUNNING: 0, RETRY_WAIT: 0, WAITING_FOR_APPROVAL: 0,
        PAUSED: 0, SUCCEEDED: 0, FAILED: 0, CANCELLED: 0,
      },
      active: 0, terminal: 0,
    });
  });
});
