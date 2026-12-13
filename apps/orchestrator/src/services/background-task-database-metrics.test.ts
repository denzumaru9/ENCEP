import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { DatabaseBackgroundTaskMetrics } from './background-task-database-metrics.js';

describe('DatabaseBackgroundTaskMetrics', () => {
  it('returns fixed, database-authoritative lifecycle buckets without identifiers', async () => {
    const groupBy = vi.fn().mockResolvedValue([
      { status: 'QUEUED', _count: { _all: 3 } },
      { status: 'RUNNING', _count: { _all: 2 } },
      { status: 'PAUSED', _count: { _all: 4 } },
      { status: 'SUCCEEDED', _count: { _all: 5 } },
      { status: 'FAILED', _count: { _all: 1 } },
    ]);
    const metrics = new DatabaseBackgroundTaskMetrics({
      backgroundTask: { groupBy },
    } as unknown as PrismaClient);

    const snapshot = await metrics.snapshot();

    expect(snapshot).toEqual({
      total: 15,
      active: 5,
      terminal: 6,
      byStatus: {
        QUEUED: 3,
        RUNNING: 2,
        RETRY_WAIT: 0,
        WAITING_FOR_APPROVAL: 0,
        PAUSED: 4,
        SUCCEEDED: 5,
        FAILED: 1,
        CANCELLED: 0,
      },
    });
    expect(groupBy).toHaveBeenCalledWith({
      by: ['status'],
      _count: { _all: true },
    });
    expect(JSON.stringify(snapshot)).not.toMatch(/creatorId|taskId|idempotencyKey/);
  });

  it('returns zero-valued buckets when the database has no tasks', async () => {
    const metrics = new DatabaseBackgroundTaskMetrics({
      backgroundTask: { groupBy: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaClient);

    const snapshot = await metrics.snapshot();
    expect(snapshot.total).toBe(0);
    expect(snapshot.active).toBe(0);
    expect(snapshot.terminal).toBe(0);
    expect(Object.values(snapshot.byStatus)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
