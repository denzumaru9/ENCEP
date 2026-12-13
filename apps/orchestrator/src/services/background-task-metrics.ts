export const BACKGROUND_TASK_TYPES = ['SYSTEM_HEALTH_CHECK'] as const;
export type BackgroundTaskTypeMetric = (typeof BACKGROUND_TASK_TYPES)[number];
export type BackgroundTaskOutcomeMetric = 'success' | 'retry' | 'failed' | 'denied';

const HISTOGRAM_BUCKETS = [0.1, 0.5, 1, 5, 15, 60, 300] as const;

type HistogramSnapshot = {
  boundariesSeconds: readonly number[];
  bucketCounts: readonly number[];
  overflowCount: number;
};

export type BackgroundTaskMetricsSnapshot = {
  workerUp: boolean;
  workerLastSuccessTimestampSeconds: number | null;
  claims: Record<BackgroundTaskTypeMetric, number>;
  attempts: Record<BackgroundTaskTypeMetric, Record<BackgroundTaskOutcomeMetric, number>>;
  leaseExpirations: Record<BackgroundTaskTypeMetric, number>;
  executionDuration: Record<BackgroundTaskTypeMetric, HistogramSnapshot>;
  queueDelay: Record<BackgroundTaskTypeMetric, HistogramSnapshot>;
};

export interface BackgroundTaskMetrics {
  setWorkerUp(up: boolean): void;
  recordWorkerSuccess(timestampSeconds: number): void;
  recordClaim(type: BackgroundTaskTypeMetric, queueDelaySeconds: number): void;
  recordAttempt(type: BackgroundTaskTypeMetric, outcome: BackgroundTaskOutcomeMetric): void;
  recordExecutionDuration(type: BackgroundTaskTypeMetric, durationSeconds: number): void;
  recordLeaseExpiration(type: BackgroundTaskTypeMetric): void;
}

function histogram(): { counts: number[]; overflow: number } {
  return { counts: HISTOGRAM_BUCKETS.map(() => 0), overflow: 0 };
}

function observe(target: { counts: number[]; overflow: number }, value: number) {
  const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0;
  const index = HISTOGRAM_BUCKETS.findIndex((bound) => safeValue <= bound);
  if (index === -1) target.overflow += 1;
  else target.counts[index] += 1;
}

function emptyOutcomeCounts(): Record<BackgroundTaskOutcomeMetric, number> {
  return { success: 0, retry: 0, failed: 0, denied: 0 };
}

/** Process-local aggregate metrics. No task, Creator, or idempotency identifiers are accepted. */
export class InMemoryBackgroundTaskMetrics implements BackgroundTaskMetrics {
  private workerUp = false;
  private workerLastSuccessTimestampSeconds: number | null = null;
  private readonly claims = { SYSTEM_HEALTH_CHECK: 0 };
  private readonly attempts = { SYSTEM_HEALTH_CHECK: emptyOutcomeCounts() };
  private readonly leaseExpirations = { SYSTEM_HEALTH_CHECK: 0 };
  private readonly executionDuration = { SYSTEM_HEALTH_CHECK: histogram() };
  private readonly queueDelay = { SYSTEM_HEALTH_CHECK: histogram() };

  setWorkerUp(up: boolean) { this.workerUp = up; }

  recordWorkerSuccess(timestampSeconds: number) {
    if (Number.isFinite(timestampSeconds) && timestampSeconds >= 0) {
      this.workerLastSuccessTimestampSeconds = timestampSeconds;
    }
  }

  recordClaim(type: BackgroundTaskTypeMetric, queueDelaySeconds: number) {
    this.claims[type] += 1;
    observe(this.queueDelay[type], queueDelaySeconds);
  }

  recordAttempt(type: BackgroundTaskTypeMetric, outcome: BackgroundTaskOutcomeMetric) {
    this.attempts[type][outcome] += 1;
  }

  recordExecutionDuration(type: BackgroundTaskTypeMetric, durationSeconds: number) {
    observe(this.executionDuration[type], durationSeconds);
  }

  recordLeaseExpiration(type: BackgroundTaskTypeMetric) {
    this.leaseExpirations[type] += 1;
  }

  snapshot(): BackgroundTaskMetricsSnapshot {
    const copyHistogram = (value: { counts: number[]; overflow: number }): HistogramSnapshot => ({
      boundariesSeconds: [...HISTOGRAM_BUCKETS],
      bucketCounts: [...value.counts],
      overflowCount: value.overflow,
    });
    return {
      workerUp: this.workerUp,
      workerLastSuccessTimestampSeconds: this.workerLastSuccessTimestampSeconds,
      claims: { ...this.claims },
      attempts: { SYSTEM_HEALTH_CHECK: { ...this.attempts.SYSTEM_HEALTH_CHECK } },
      leaseExpirations: { ...this.leaseExpirations },
      executionDuration: { SYSTEM_HEALTH_CHECK: copyHistogram(this.executionDuration.SYSTEM_HEALTH_CHECK) },
      queueDelay: { SYSTEM_HEALTH_CHECK: copyHistogram(this.queueDelay.SYSTEM_HEALTH_CHECK) },
    };
  }
}

export const NOOP_BACKGROUND_TASK_METRICS: BackgroundTaskMetrics = {
  setWorkerUp: () => undefined,
  recordWorkerSuccess: () => undefined,
  recordClaim: () => undefined,
  recordAttempt: () => undefined,
  recordExecutionDuration: () => undefined,
  recordLeaseExpiration: () => undefined,
};
