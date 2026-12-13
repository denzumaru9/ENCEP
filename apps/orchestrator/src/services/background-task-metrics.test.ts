import { describe, expect, it } from 'vitest';
import { InMemoryBackgroundTaskMetrics } from './background-task-metrics.js';

describe('InMemoryBackgroundTaskMetrics', () => {
  it('keeps only bounded aggregate labels and records worker lifecycle events', () => {
    const metrics = new InMemoryBackgroundTaskMetrics();
    metrics.setWorkerUp(true);
    metrics.recordClaim('SYSTEM_HEALTH_CHECK', 2);
    metrics.recordAttempt('SYSTEM_HEALTH_CHECK', 'success');
    metrics.recordExecutionDuration('SYSTEM_HEALTH_CHECK', 12);
    metrics.recordLeaseExpiration('SYSTEM_HEALTH_CHECK');
    metrics.recordWorkerSuccess(1_797_000_000);

    const snapshot = metrics.snapshot();
    expect(snapshot.workerUp).toBe(true);
    expect(snapshot.workerLastSuccessTimestampSeconds).toBe(1_797_000_000);
    expect(snapshot.claims.SYSTEM_HEALTH_CHECK).toBe(1);
    expect(snapshot.attempts.SYSTEM_HEALTH_CHECK.success).toBe(1);
    expect(snapshot.leaseExpirations.SYSTEM_HEALTH_CHECK).toBe(1);
    expect(snapshot.executionDuration.SYSTEM_HEALTH_CHECK.bucketCounts.reduce((a, b) => a + b, 0)).toBe(1);
    expect(snapshot.queueDelay.SYSTEM_HEALTH_CHECK.bucketCounts.reduce((a, b) => a + b, 0)).toBe(1);
    expect(Object.keys(snapshot.claims)).toEqual(['SYSTEM_HEALTH_CHECK']);
  });

  it('bounds histogram storage and ignores invalid success timestamps', () => {
    const metrics = new InMemoryBackgroundTaskMetrics();
    metrics.recordExecutionDuration('SYSTEM_HEALTH_CHECK', 10_000);
    metrics.recordExecutionDuration('SYSTEM_HEALTH_CHECK', Number.NaN);
    metrics.recordWorkerSuccess(Number.NaN);

    const snapshot = metrics.snapshot();
    expect(snapshot.executionDuration.SYSTEM_HEALTH_CHECK.overflowCount).toBe(1);
    expect(snapshot.executionDuration.SYSTEM_HEALTH_CHECK.bucketCounts.reduce((a, b) => a + b, 0)).toBe(1);
    expect(snapshot.workerLastSuccessTimestampSeconds).toBeNull();
    expect(snapshot.executionDuration.SYSTEM_HEALTH_CHECK.bucketCounts).toHaveLength(7);
  });

  it('returns defensive snapshots that cannot mutate internal counters', () => {
    const metrics = new InMemoryBackgroundTaskMetrics();
    metrics.recordAttempt('SYSTEM_HEALTH_CHECK', 'success');
    const snapshot = metrics.snapshot();
    snapshot.attempts.SYSTEM_HEALTH_CHECK.success = 99;
    expect(metrics.snapshot().attempts.SYSTEM_HEALTH_CHECK.success).toBe(1);
  });
});
