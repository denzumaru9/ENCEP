import type { PrismaClient } from '@prisma/client';

export const BACKGROUND_TASK_STATUSES = [
  'QUEUED',
  'RUNNING',
  'RETRY_WAIT',
  'WAITING_FOR_APPROVAL',
  'PAUSED',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
] as const;

export type BackgroundTaskStatusMetric = (typeof BACKGROUND_TASK_STATUSES)[number];

export type BackgroundTaskLifecycleSnapshot = {
  total: number;
  active: number;
  terminal: number;
  byStatus: Record<BackgroundTaskStatusMetric, number>;
};

/**
 * Reads database-authoritative, cross-Creator aggregate counts.
 * The query returns only fixed status buckets; it never selects Creator or task identifiers.
 */
export class DatabaseBackgroundTaskMetrics {
  constructor(private readonly db: PrismaClient) {}

  async snapshot(): Promise<BackgroundTaskLifecycleSnapshot> {
    const grouped = await this.db.backgroundTask.groupBy({
      by: ['status'],
      _count: { _all: true },
    });

    const byStatus = Object.fromEntries(
      BACKGROUND_TASK_STATUSES.map((status) => [status, 0]),
    ) as Record<BackgroundTaskStatusMetric, number>;

    for (const item of grouped) {
      if (Object.prototype.hasOwnProperty.call(byStatus, item.status)) {
        byStatus[item.status as BackgroundTaskStatusMetric] = item._count._all;
      }
    }

    return {
      total: BACKGROUND_TASK_STATUSES.reduce((sum, status) => sum + byStatus[status], 0),
      active: byStatus.QUEUED + byStatus.RUNNING + byStatus.RETRY_WAIT + byStatus.WAITING_FOR_APPROVAL,
      terminal: byStatus.SUCCEEDED + byStatus.FAILED + byStatus.CANCELLED,
      byStatus,
    };
  }
}
