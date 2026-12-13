import { Prisma, type PrismaClient } from '@prisma/client';
import { NOOP_BACKGROUND_TASK_METRICS, type BackgroundTaskMetrics, type BackgroundTaskTypeMetric } from './background-task-metrics.js';

const LEASE_MS = 30_000;
const POLL_MS = 2_000;

type LeasedTask = {
  id: string;
  creatorId: string;
  leaseOwner: string | null;
  leaseVersion: number;
  attempts: number;
  maxAttempts: number;
};

export class BackgroundTaskWorker {
  private running = false;
  private ready = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wake: (() => void) | undefined;
  private loopPromise: Promise<void> | undefined;

  constructor(
    private readonly db: PrismaClient,
    private readonly workerId: string,
    private readonly metrics: BackgroundTaskMetrics = NOOP_BACKGROUND_TASK_METRICS,
  ) {}

  private metric(record: () => void) {
    try { record(); } catch { /* Observability must never interrupt task processing. */ }
  }

  private metricType(type: string): BackgroundTaskTypeMetric | null {
    return type === 'SYSTEM_HEALTH_CHECK' ? type : null;
  }

  private async renewLease(task: LeasedTask): Promise<boolean> {
    const now = new Date();
    return this.db.$transaction(async (tx) => {
      const changed = await tx.backgroundTask.updateMany({
        where: { id: task.id, creatorId: task.creatorId, status: 'RUNNING',
          leaseOwner: task.leaseOwner, leaseVersion: task.leaseVersion,
          leaseExpiresAt: { gt: now } },
        data: { heartbeatAt: now, leaseExpiresAt: new Date(now.getTime() + LEASE_MS) },
      });
      if (changed.count !== 1) return false;
      await tx.securityAuditLog.create({
        data: { creatorId: task.creatorId, action: 'background_task.heartbeat', outcome: 'success',
          metadata: { taskId: task.id, leaseVersion: task.leaseVersion } },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async withLeaseHeartbeat<T>(
    task: LeasedTask,
    operation: () => Promise<T>,
  ): Promise<{ leaseValid: boolean; result: T }> {
    let leaseLost = false;
    let heartbeatInFlight: Promise<void> | undefined;
    const heartbeatTimer = setInterval(() => {
      if (heartbeatInFlight || leaseLost) return;
      heartbeatInFlight = this.renewLease(task)
        .then((renewed) => { if (!renewed) leaseLost = true; })
        .catch((error) => {
          leaseLost = true;
          console.error('[AIComp] Background worker lease heartbeat failed:', error);
        })
        .finally(() => { heartbeatInFlight = undefined; });
    }, LEASE_MS / 3);
    let result!: T;
    try {
      result = await operation();
    } finally {
      clearInterval(heartbeatTimer);
      // Wait for an in-flight renewal before deciding whether the lease is still valid.
      if (heartbeatInFlight) await heartbeatInFlight;
    }
    return { leaseValid: !leaseLost, result };
  }

  isReady(): boolean {
    return this.running && this.ready;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.metric(() => this.metrics.setWorkerUp(true));
    this.loopPromise = this.loop();
    console.log(`[AIComp] Background task worker started: ${this.workerId}`);
  }

  async stop() {
    this.running = false;
    this.ready = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.wake?.();
    await this.loopPromise;
    this.loopPromise = undefined;
    this.metric(() => this.metrics.setWorkerUp(false));
  }

  private async loop() {
    while (this.running) {
      try {
        await this.runOnce();
        if (!this.ready) {
          this.ready = true;
          console.log('[AIComp] Background task worker ready: database polling succeeded');
        }
      } catch (error) {
        console.error('[AIComp] Background worker iteration failed:', error);
      }
      if (this.running) await new Promise<void>((resolve) => {
        this.wake = resolve;
        this.timer = setTimeout(() => { this.wake = undefined; resolve(); }, POLL_MS);
      });
    }
  }

  private async auditedTransition(
    task: LeasedTask,
    data: Prisma.BackgroundTaskUpdateManyMutationInput,
    action: string,
    outcome: string,
    metadata: Record<string, unknown>,
    recheckCreatorState = false,
    leaseExpiryCutoff?: Date,
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      let nextData = data;
      let nextAction = action;
      let nextOutcome = outcome;
      let nextMetadata = metadata;

      // Recheck the safety gate in the same serializable transaction as completion.
      // This prevents a stale pre-execution permission check from overriding a newer stop.
      if (recheckCreatorState) {
        const [taskPermission, contextPermission, safety, creator] = await Promise.all([
          tx.creatorPermission.findUnique({ where: { creatorId_resource_action: {
            creatorId: task.creatorId, resource: 'background_task', action: 'manage' } }, select: { granted: true } }),
          tx.creatorPermission.findUnique({ where: { creatorId_resource_action: {
            creatorId: task.creatorId, resource: 'creator_context', action: 'manage' } }, select: { granted: true } }),
          tx.creatorSafetyState.findUnique({ where: { creatorId: task.creatorId }, select: { emergencyStopped: true } }),
          tx.creator.findUnique({ where: { id: task.creatorId }, select: { disabledAt: true } }),
        ]);
        const blocked = !taskPermission?.granted || !contextPermission?.granted
          || safety?.emergencyStopped || !creator || creator.disabledAt;
        if (blocked) {
          nextData = {
            status: 'PAUSED',
            leaseOwner: null,
            leaseExpiresAt: null,
            heartbeatAt: null,
            errorCode: safety?.emergencyStopped ? 'CREATOR_EMERGENCY_STOP'
              : !creator || creator.disabledAt ? 'CREATOR_DISABLED' : 'PERMISSION_REVOKED',
          };
          nextAction = 'background_task.execution_blocked';
          nextOutcome = 'denied';
          nextMetadata = { ...metadata, reason: nextData.errorCode };
        }
      }

      const changed = await tx.backgroundTask.updateMany({
        where: {
          id: task.id, creatorId: task.creatorId, status: 'RUNNING',
          leaseOwner: task.leaseOwner, leaseVersion: task.leaseVersion,
          // Recovery must prove the lease is still expired; a concurrent heartbeat may have renewed it.
          ...(action === 'background_task.lease_expired'
            ? { leaseExpiresAt: { lte: leaseExpiryCutoff ?? new Date() } }
            : { leaseExpiresAt: { gt: new Date() } }),
        },
        data: nextData,
      });
      if (changed.count !== 1) return false;

      await tx.securityAuditLog.create({
        data: { creatorId: task.creatorId, action: nextAction, outcome: nextOutcome,
          metadata: { taskId: task.id, leaseVersion: task.leaseVersion, ...nextMetadata } },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async recoverExpiredLeases(now: Date) {
    const expired = await this.db.backgroundTask.findMany({
      where: { status: 'RUNNING', leaseExpiresAt: { lte: now } },
      select: { id: true, creatorId: true, leaseOwner: true, leaseVersion: true, attempts: true, maxAttempts: true },
    });

    for (const task of expired) {
      const retry = task.attempts < task.maxAttempts;
      const delayMs = Math.min(60_000, 2 ** task.attempts * 1_000);
      const transitioned = await this.auditedTransition(task, {
        status: retry ? 'RETRY_WAIT' : 'FAILED',
        nextRunAt: new Date(now.getTime() + delayMs),
        completedAt: retry ? null : now,
        leaseOwner: null,
        leaseExpiresAt: null,
        heartbeatAt: null,
        errorCode: retry ? 'WORKER_LEASE_EXPIRED' : 'WORKER_LEASE_EXPIRED_MAX_ATTEMPTS',
      }, 'background_task.lease_expired', retry ? 'retry_scheduled' : 'failed',
      { attempt: task.attempts, maxAttempts: task.maxAttempts }, false, now);
      if (transitioned) {
        const type = 'SYSTEM_HEALTH_CHECK' as const;
        this.metric(() => this.metrics.recordLeaseExpiration(type));
        this.metric(() => this.metrics.recordAttempt(type, retry ? 'retry' : 'failed'));
      }
    }
  }

  async runOnce(now = new Date()): Promise<boolean> {
    await this.recoverExpiredLeases(now);

    const candidate = await this.db.backgroundTask.findFirst({
      where: { status: { in: ['QUEUED', 'RETRY_WAIT'] }, nextRunAt: { lte: now } },
      orderBy: [{ nextRunAt: 'asc' }, { createdAt: 'asc' }],
    });
    if (!candidate) return false;

    const claim = await this.db.$transaction(async (tx) => {
      const changed = await tx.backgroundTask.updateMany({
        where: { id: candidate.id, status: candidate.status, nextRunAt: { lte: now }, leaseVersion: candidate.leaseVersion },
        data: { status: 'RUNNING', attempts: { increment: 1 }, leaseVersion: { increment: 1 },
          leaseOwner: this.workerId, leaseExpiresAt: new Date(now.getTime() + LEASE_MS), heartbeatAt: now,
          startedAt: candidate.startedAt ?? now },
      });
      if (changed.count !== 1) return false;
      await tx.securityAuditLog.create({ data: { creatorId: candidate.creatorId,
        action: 'background_task.claimed', outcome: 'success',
        metadata: { taskId: candidate.id, workerId: this.workerId } } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!claim) return false;
    const metricType = this.metricType(candidate.type);
    if (metricType) {
      const dueAt = candidate.nextRunAt instanceof Date ? candidate.nextRunAt.getTime() : now.getTime();
      this.metric(() => this.metrics.recordClaim(metricType, Math.max(0, (now.getTime() - dueAt) / 1000)));
    }

    const task = await this.db.backgroundTask.findFirst({
      where: { id: candidate.id, leaseOwner: this.workerId, leaseVersion: candidate.leaseVersion + 1 },
    });
    if (!task) return false;

    const [taskPermission, contextPermission, safety, creator] = await Promise.all([
      this.db.creatorPermission.findUnique({ where: { creatorId_resource_action: {
        creatorId: task.creatorId, resource: 'background_task', action: 'manage' } }, select: { granted: true } }),
      this.db.creatorPermission.findUnique({ where: { creatorId_resource_action: {
        creatorId: task.creatorId, resource: 'creator_context', action: 'manage' } }, select: { granted: true } }),
      this.db.creatorSafetyState.findUnique({ where: { creatorId: task.creatorId }, select: { emergencyStopped: true } }),
      this.db.creator.findUnique({ where: { id: task.creatorId }, select: { disabledAt: true } }),
    ]);
    if (!taskPermission?.granted || !contextPermission?.granted
      || safety?.emergencyStopped || !creator || creator.disabledAt) {
      const transitioned = await this.auditedTransition(task, {
        status: 'PAUSED', leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null,
        errorCode: safety?.emergencyStopped ? 'CREATOR_EMERGENCY_STOP'
          : !creator || creator.disabledAt ? 'CREATOR_DISABLED' : 'PERMISSION_REVOKED',
      }, 'background_task.execution_blocked', 'denied', {}, true);
      const type = this.metricType(task.type);
      if (transitioned && type) this.metric(() => this.metrics.recordAttempt(type, 'denied'));
      return true;
    }

    const executionStartedAt = Date.now();
    try {
      // Only an allowlisted, read-only diagnostic is executable in this first runtime slice.
      if (task.type !== 'SYSTEM_HEALTH_CHECK') throw new Error('UNSUPPORTED_TASK_TYPE');
      const execution = await this.withLeaseHeartbeat(task, () =>
        this.db.$queryRaw`SELECT 1`,
      );
      // A lost or uncertain lease must never be reported as completed.
      if (!execution.leaseValid) return true;
      const result = { status: 'ok', database: 'connected', checkedAt: now.toISOString(), workerId: this.workerId };
      const transitioned = await this.auditedTransition(task, {
        status: 'SUCCEEDED', result: result as unknown as Prisma.InputJsonValue,
        completedAt: new Date(), leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null, errorCode: null,
      }, 'background_task.succeeded', 'success', {}, true);
      const type = this.metricType(task.type);
      if (transitioned && type) {
        this.metric(() => this.metrics.recordAttempt(type, 'success'));
        this.metric(() => this.metrics.recordExecutionDuration(type, (Date.now() - executionStartedAt) / 1000));
        this.metric(() => this.metrics.recordWorkerSuccess(Date.now() / 1000));
      }
    } catch {
      const retry = task.attempts < task.maxAttempts;
      const delayMs = Math.min(60_000, 2 ** task.attempts * 1_000);
      const transitioned = await this.auditedTransition(task, {
        status: retry ? 'RETRY_WAIT' : 'FAILED',
        nextRunAt: new Date(now.getTime() + delayMs),
        completedAt: retry ? null : new Date(),
        errorCode: 'TASK_EXECUTION_FAILED',
        leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null,
      }, 'background_task.failed', retry ? 'retry_scheduled' : 'failed',
      { attempt: task.attempts }, true);
      const type = this.metricType(task.type);
      if (transitioned && type) {
        this.metric(() => this.metrics.recordAttempt(type, retry ? 'retry' : 'failed'));
        this.metric(() => this.metrics.recordExecutionDuration(type, (Date.now() - executionStartedAt) / 1000));
      }
    }
    return true;
  }
}
