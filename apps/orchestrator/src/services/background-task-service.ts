import { Prisma, type PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuthError('Request body must be an object', 400);
  return value as Record<string, unknown>;
}
function onlyKeys(body: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(body)) if (!allowed.includes(key)) throw new AuthError(`Unknown background task field: ${key}`, 400);
}
const TERMINAL = ['SUCCEEDED', 'FAILED', 'CANCELLED'] as const;

function parseIsoDateTime(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/i.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, zone] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth
    || hour > 23 || minute > 59 || second > 59) return null;
  if (zone !== 'Z' && zone !== 'z') {
    const offset = /[+-](\d{2}):(\d{2})$/.exec(zone);
    if (!offset || Number(offset[1]) > 23 || Number(offset[2]) > 59) return null;
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export class BackgroundTaskService {
  constructor(private readonly db: PrismaClient) {}

  async create(creatorId: string, input: unknown, idempotencyKey: string) {
    const body = object(input);
    onlyKeys(body, ['type', 'title', 'runAt']);
    if (body.type !== 'SYSTEM_HEALTH_CHECK') throw new AuthError('Unsupported background task type', 400);
    const title = body.title;
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) {
      throw new AuthError('title must contain 1–120 characters', 400);
    }
    if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 8 || idempotencyKey.length > 128) {
      throw new AuthError('A valid Idempotency-Key header is required', 400);
    }
    const now = new Date();
    if (body.runAt !== undefined && (typeof body.runAt !== 'string' || !body.runAt.trim())) {
      throw new AuthError('runAt must be an ISO date-time string', 400);
    }
    const runAt = body.runAt === undefined ? now : parseIsoDateTime(body.runAt);
    if (!runAt || !Number.isFinite(runAt.getTime()) || runAt.getTime() < now.getTime() - 30_000
      || runAt.getTime() > now.getTime() + 30 * 24 * 60 * 60 * 1000) {
      throw new AuthError('runAt must be now or within the next 30 days', 400);
    }
    const matchesRequest = (task: { type: string; title: string; runAt: Date }) =>
      task.type === 'SYSTEM_HEALTH_CHECK'
      && task.title === title.trim()
      // An omitted runAt means "schedule immediately"; it is intentionally not
      // compared with the newly computed current time on an idempotent replay.
      && (body.runAt === undefined || task.runAt.getTime() === runAt.getTime());
    const existing = await this.db.backgroundTask.findFirst({ where: { creatorId, idempotencyKey } });
    if (existing) {
      if (!matchesRequest(existing)) throw new AuthError('Idempotency-Key was already used for a different request', 409);
      return { task: existing, replayed: true };
    }
    try {
      return await this.db.$transaction(async (tx) => {
        const task = await tx.backgroundTask.create({
          data: { creatorId, type: 'SYSTEM_HEALTH_CHECK', title: title.trim(), payload: {} as Prisma.InputJsonValue,
            idempotencyKey, runAt, nextRunAt: runAt, status: 'QUEUED', maxAttempts: 3 },
        });
        await tx.securityAuditLog.create({ data: { creatorId, action: 'background_task.create', outcome: 'success',
          metadata: { taskId: task.id, type: task.type, runAt: task.runAt instanceof Date ? task.runAt.toISOString() : null } } });
        return { task, replayed: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        ? (error as { code?: unknown }).code : undefined;
      if (code === 'P2002' || code === 'P2034') {
        const raced = await this.db.backgroundTask.findFirst({ where: { creatorId, idempotencyKey } });
        if (raced) {
          if (!matchesRequest(raced)) throw new AuthError('Idempotency-Key was already used for a different request', 409);
          return { task: raced, replayed: true };
        }
      }
      throw error;
    }
  }

  async list(creatorId: string, limit = 20) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new AuthError('limit must be from 1 to 50', 400);
    return this.db.backgroundTask.findMany({ where: { creatorId }, orderBy: { createdAt: 'desc' }, take: limit });
  }

  async summary(creatorId: string) {
    const grouped = await this.db.backgroundTask.groupBy({
      by: ['status'],
      where: { creatorId },
      _count: { _all: true },
    });
    const statuses = ['QUEUED', 'RUNNING', 'RETRY_WAIT', 'WAITING_FOR_APPROVAL', 'PAUSED',
      'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;
    const byStatus = Object.fromEntries(statuses.map((status) => [status, 0])) as Record<(typeof statuses)[number], number>;
    for (const item of grouped) {
      if (Object.prototype.hasOwnProperty.call(byStatus, item.status)) {
        byStatus[item.status as (typeof statuses)[number]] = item._count._all;
      }
    }
    const total = statuses.reduce((sum, status) => sum + byStatus[status], 0);
    return {
      total,
      byStatus,
      active: (byStatus.QUEUED ?? 0) + (byStatus.RUNNING ?? 0)
        + (byStatus.RETRY_WAIT ?? 0) + (byStatus.WAITING_FOR_APPROVAL ?? 0),
      terminal: (byStatus.SUCCEEDED ?? 0) + (byStatus.FAILED ?? 0) + (byStatus.CANCELLED ?? 0),
    };
  }

  async get(creatorId: string, id: string) {
    const task = await this.db.backgroundTask.findFirst({ where: { id, creatorId } });
    if (!task) throw new AuthError('Background task not found', 404);
    return task;
  }

  private async transition(
    creatorId: string,
    id: string,
    action: string,
    where: Prisma.BackgroundTaskWhereInput,
    data: Prisma.BackgroundTaskUpdateManyMutationInput,
    failureMessage: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const changed = await tx.backgroundTask.updateMany({ where: { id, creatorId, ...where }, data });
      if (changed.count !== 1) throw new AuthError(failureMessage, 409);
      await tx.securityAuditLog.create({
        data: { creatorId, action, outcome: 'success', metadata: { taskId: id } },
      });
      const task = await tx.backgroundTask.findFirst({ where: { id, creatorId } });
      if (!task) throw new AuthError('Background task not found', 404);
      return task;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async pause(creatorId: string, id: string) {
    return this.transition(creatorId, id, 'background_task.pause',
      { status: { in: ['QUEUED', 'RETRY_WAIT', 'RUNNING'] } },
      { status: 'PAUSED', leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null },
      'Task cannot be paused in its current state');
  }

  async resume(creatorId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      const current = await tx.backgroundTask.findFirst({
        where: { id, creatorId, status: 'PAUSED' },
        select: { attempts: true, maxAttempts: true },
      });
      if (!current || current.attempts >= current.maxAttempts) {
        throw new AuthError('Task cannot be resumed; it may be terminal or out of retries', 409);
      }

      // Compare the observed counters in the update so a concurrent resume cannot
      // bypass the task's own retry budget.
      const changed = await tx.backgroundTask.updateMany({
        where: {
          id, creatorId, status: 'PAUSED',
          attempts: current.attempts,
          maxAttempts: current.maxAttempts,
        },
        data: { status: 'QUEUED', nextRunAt: new Date(), errorCode: null },
      });
      if (changed.count !== 1) throw new AuthError('Task cannot be resumed; its state changed', 409);

      await tx.securityAuditLog.create({
        data: { creatorId, action: 'background_task.resume', outcome: 'success', metadata: { taskId: id } },
      });
      const task = await tx.backgroundTask.findFirst({ where: { id, creatorId } });
      if (!task) throw new AuthError('Background task not found', 404);
      return task;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async cancel(creatorId: string, id: string) {
    return this.transition(creatorId, id, 'background_task.cancel',
      { status: { notIn: [...TERMINAL] } },
      { status: 'CANCELLED', completedAt: new Date(), leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null },
      'Task not found or already terminal');
  }
}
