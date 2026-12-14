import type { PrismaClient } from '@prisma/client';
import type { EngineeringWorkItem, LifecycleAuditRecord, LifecycleSnapshot, LifecycleStore, LifecycleTransition } from './engineering-lifecycle.js';

/** Durable lifecycle adapter. Revision compare-and-swap and event append share one transaction. */
export class PrismaLifecycleStore implements LifecycleStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createWorkItem(item: EngineeringWorkItem): Promise<void> {
    await this.prisma.engineeringWorkItem.create({ data: {
      id: item.id, title: item.title, status: item.status, revision: item.revision,
      commitSha: item.commitSha ?? null, updatedAt: new Date(item.updatedAt),
    } });
  }

  async getSnapshot(workItemId: string): Promise<LifecycleSnapshot | null> {
    const row = await this.prisma.engineeringWorkItem.findUnique({
      where: { id: workItemId }, include: { transitions: { orderBy: { revision: 'asc' } }, auditRecords: { orderBy: { createdAt: 'asc' } } },
    });
    if (!row) return null;
    return {
      workItem: { id: row.id, title: row.title, status: row.status, revision: row.revision,
        ...(row.commitSha ? { commitSha: row.commitSha } : {}), updatedAt: row.updatedAt.toISOString() },
      auditRecords: row.auditRecords.map((audit) => ({ id: audit.id, workItemId: audit.workItemId,
        expectedRevision: audit.expectedRevision, requestedStatus: audit.requestedStatus, commitSha: audit.commitSha,
        actorId: audit.actorId, actorKind: audit.actorKind, outcome: audit.outcome,
        reason: audit.reason, createdAt: audit.createdAt.toISOString() })),
      transitions: row.transitions.map((event) => ({
        id: event.id, workItemId: event.workItemId, revision: event.revision,
        eventType: event.eventType, fromStatus: event.fromStatus, toStatus: event.toStatus,
        commitSha: event.commitSha, actorId: event.actorId, actorKind: event.actorKind,
        reason: event.reason, evidenceIds: [...event.evidenceIds],
        ...(event.approval === null ? {} : { approval: event.approval as unknown as LifecycleTransition['approval'] }),
        createdAt: event.createdAt.toISOString(),
      })),
    };
  }

  async appendAudit(record: LifecycleAuditRecord): Promise<void> {
    await this.prisma.engineeringLifecycleAudit.create({ data: {
      id: record.id, workItemId: record.workItemId, expectedRevision: record.expectedRevision,
      requestedStatus: record.requestedStatus, commitSha: record.commitSha, actorId: record.actorId,
      actorKind: record.actorKind, outcome: record.outcome, reason: record.reason,
      createdAt: new Date(record.createdAt),
    } });
  }

  async appendTransition(workItemId: string, expectedRevision: number, next: EngineeringWorkItem, event: LifecycleTransition): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.engineeringWorkItem.updateMany({
        where: { id: workItemId, revision: expectedRevision },
        data: { title: next.title, status: next.status, revision: next.revision,
          commitSha: next.commitSha ?? null, updatedAt: new Date(next.updatedAt) },
      });
      if (updated.count !== 1) throw new Error('Work item revision conflict');
      await tx.engineeringLifecycleTransition.create({ data: {
        id: event.id, workItemId, revision: event.revision, eventType: event.eventType,
        fromStatus: event.fromStatus, toStatus: event.toStatus, commitSha: event.commitSha,
        actorId: event.actorId, actorKind: event.actorKind, reason: event.reason,
        evidenceIds: event.evidenceIds, approval: event.approval ? { id: event.approval.id, workItemId: event.approval.workItemId,
          revision: event.approval.revision, commitSha: event.approval.commitSha, action: event.approval.action,
          approvedBy: event.approval.approvedBy, approvedAt: event.approval.approvedAt } : undefined,
        createdAt: new Date(event.createdAt),
      } });
    });
  }
}
