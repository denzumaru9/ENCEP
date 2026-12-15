import { randomUUID } from 'node:crypto';
import type { EvidenceRecord, QualityGateResult } from './evidence-registry.js';
import { isEvidenceFresh, validateEvidenceRecord } from './evidence-registry.js';

export const ENGINEERING_STATUSES = ['planned', 'implemented', 'tested', 'validated', 'accepted'] as const;
export type EngineeringStatus = (typeof ENGINEERING_STATUSES)[number];
export type LifecycleActorKind = 'system' | 'contributor' | 'project_owner';

export interface EngineeringWorkItem {
  id: string;
  title: string;
  status: EngineeringStatus;
  revision: number;
  commitSha?: string;
  updatedAt: string;
}
export interface LifecycleApproval {
  id: string;
  workItemId: string;
  revision: number;
  commitSha: string;
  action: 'accept';
  approvedBy: string;
  approvedAt: string;
}
export interface LifecycleTransition {
  id: string;
  workItemId: string;
  revision: number;
  eventType: 'transition' | 'revision_reset';
  fromStatus: EngineeringStatus;
  toStatus: EngineeringStatus;
  commitSha: string;
  actorId: string;
  actorKind: LifecycleActorKind;
  reason: string;
  evidenceIds: string[];
  approval?: LifecycleApproval;
  createdAt: string;
}
export interface LifecycleAuditRecord {
  id: string;
  workItemId: string;
  expectedRevision: number;
  requestedStatus: EngineeringStatus;
  commitSha: string;
  actorId: string;
  actorKind: LifecycleActorKind;
  outcome: 'rejected';
  reason: string;
  createdAt: string;
}
export interface LifecycleSnapshot {
  workItem: EngineeringWorkItem;
  transitions: LifecycleTransition[];
  auditRecords: LifecycleAuditRecord[];
}
export interface LifecycleEvidenceSource {
  listForCommit(commitSha: string): Promise<EvidenceRecord[]>;
  listGateResults(gateId: string, commitSha: string): Promise<QualityGateResult[]>;
}
export interface LifecyclePrincipal {
  readonly actorId: string;
  readonly actorKind: LifecycleActorKind;
  /** Server-resolved session ID; required by owner approval authorization. */
  readonly sessionId?: string;
}
export interface LifecycleTransitionInput {
  expectedRevision: number;
  targetStatus: EngineeringStatus;
  commitSha: string;
  reason: string;
  qualityGateId?: string;
  approval?: LifecycleApproval;
  now: string;
}
export interface LifecycleTransitionValidationInput extends LifecycleTransitionInput {
  principal: LifecyclePrincipal;
  evidence: EvidenceRecord[];
  gateResults: QualityGateResult[];
}
export interface LifecycleStore {
  createWorkItem(item: EngineeringWorkItem): Promise<void>;
  getSnapshot(workItemId: string): Promise<LifecycleSnapshot | null>;
  /** Must compare expectedRevision and append the event atomically. */
  appendTransition(workItemId: string, expectedRevision: number, next: EngineeringWorkItem, event: LifecycleTransition): Promise<void>;
  appendAudit(record: LifecycleAuditRecord): Promise<void>;
}
export interface LifecycleAuthorizer {
  /** The principal must be created from server-verified authentication context, never client payload. */
  isProjectOwner(principal: LifecyclePrincipal, context: { workItemId: string; revision: number; commitSha: string }): Promise<boolean>;
}
export interface LifecycleRevisionInput {
  expectedRevision: number;
  commitSha: string;
  reason: string;
  now: string;
}
const FULL_SHA = /^[a-f0-9]{40}$/i;
const NEXT: Record<EngineeringStatus, EngineeringStatus | null> = {
  planned: 'implemented', implemented: 'tested', tested: 'validated', validated: 'accepted', accepted: null,
};
function requireText(value: string, label: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(label + ' must not be empty');
}
function validTime(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(label + ' must be valid');
  return parsed;
}
function passingEvidence(evidence: EvidenceRecord[], kind: EvidenceRecord['kind'], sha: string, now: string): EvidenceRecord[] {
  return evidence.filter((item) => {
    validateEvidenceRecord(item);
    return item.kind === kind && item.outcome === 'passed' && isEvidenceFresh(item, sha, now);
  });
}
export function validateLifecycleTransition(current: EngineeringWorkItem, input: LifecycleTransitionValidationInput): void {
  requireText(current.id, 'Work item id');
  requireText(input.principal.actorId, 'Actor id');
  requireText(input.reason, 'Transition reason');
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision !== current.revision) throw new Error('Work item revision conflict');
  if (!FULL_SHA.test(input.commitSha)) throw new Error('Transition requires a full commit SHA');
  const now = validTime(input.now, 'Transition time');
  if (input.targetStatus !== NEXT[current.status]) throw new Error('Illegal lifecycle transition: ' + current.status + ' -> ' + input.targetStatus);
  if (current.commitSha && current.commitSha.toLowerCase() !== input.commitSha.toLowerCase()) {
    throw new Error('Commit changed; create a new work item revision before continuing lifecycle');
  }
  if (input.targetStatus === 'implemented' && passingEvidence(input.evidence, 'diff', input.commitSha, input.now).length === 0) {
    throw new Error('implemented requires fresh passing diff evidence for the target commit');
  }
  if (input.targetStatus === 'tested' && passingEvidence(input.evidence, 'test', input.commitSha, input.now).length === 0) {
    throw new Error('tested requires fresh passing test evidence for the target commit');
  }
  if (input.targetStatus === 'validated') {
    const gates = input.gateResults ?? [];
    const passingGate = gates.some((gate) => gate.status === 'passed' &&
      gate.commitSha.toLowerCase() === input.commitSha.toLowerCase() &&
      validTime(gate.evaluatedAt, 'Quality gate evaluation time') <= now &&
      gate.evidenceIds.every((id) => input.evidence.some((record) => record.id === id && isEvidenceFresh(record, input.commitSha, input.now))));
    if (!passingGate) throw new Error('validated requires a fresh passing quality gate for the target commit');
    const reviews = passingEvidence(input.evidence, 'review', input.commitSha, input.now);
    if (reviews.length === 0 || !reviews.some((review) => gates.some((gate) => gate.status === 'passed' && gate.commitSha.toLowerCase() === input.commitSha.toLowerCase() && gate.evidenceIds.includes(review.id)))) {
      throw new Error('validated requires passing review evidence included in the passing gate');
    }
  }
  if (input.targetStatus === 'accepted') {
    const approval = input.approval;
    if (input.principal.actorKind !== 'project_owner' || !approval || !FULL_SHA.test(approval.commitSha) ||
      approval.action !== 'accept' || approval.workItemId !== current.id ||
      approval.revision !== current.revision || approval.commitSha.toLowerCase() !== input.commitSha.toLowerCase() ||
      approval.approvedBy !== input.principal.actorId || !approval.id.trim() ||
      validTime(approval.approvedAt, 'Approval time') > now) {
      throw new Error('accepted requires explicit project-owner approval bound to this item, revision, and commit');
    }
  }
}
export class EngineeringLifecycle {
  constructor(private readonly store: LifecycleStore, private readonly authorizer: LifecycleAuthorizer, private readonly evidenceSource: LifecycleEvidenceSource) {}
  async create(item: { id: string; title: string; now: string }): Promise<LifecycleSnapshot> {
    requireText(item.id, 'Work item id'); requireText(item.title, 'Work item title');
    validTime(item.now, 'Creation time');
    const workItem: EngineeringWorkItem = { ...item, status: 'planned', revision: 0, updatedAt: item.now };
    await this.store.createWorkItem(workItem);
    return this.get(item.id);
  }
  async get(workItemId: string): Promise<LifecycleSnapshot> {
    const snapshot = await this.store.getSnapshot(workItemId);
    if (!snapshot) throw new Error('Unknown work item: ' + workItemId);
    return snapshot;
  }
  async transition(workItemId: string, principal: LifecyclePrincipal, input: LifecycleTransitionInput): Promise<LifecycleSnapshot> {
    const snapshot = await this.get(workItemId);
    try {
    if (input.targetStatus !== NEXT[snapshot.workItem.status]) throw new Error('Illegal lifecycle transition: ' + snapshot.workItem.status + ' -> ' + input.targetStatus);
    if (input.targetStatus === 'validated' && !input.qualityGateId?.trim()) throw new Error('validated requires a quality gate id');
    const evidence = await this.evidenceSource.listForCommit(input.commitSha);
    const gateResults = input.targetStatus === 'validated'
      ? await this.evidenceSource.listGateResults(input.qualityGateId!, input.commitSha) : [];
    validateLifecycleTransition(snapshot.workItem, { ...input, principal, evidence, gateResults });
    if (input.targetStatus === 'accepted' && !(await this.authorizer.isProjectOwner(principal, { workItemId, revision: snapshot.workItem.revision, commitSha: input.commitSha.toLowerCase() }))) {
      throw new Error('Actor is not authorized as project owner');
    }
    const next: EngineeringWorkItem = { ...snapshot.workItem, status: input.targetStatus,
      revision: snapshot.workItem.revision + 1, commitSha: input.commitSha.toLowerCase(), updatedAt: input.now };
    const requiredEvidence = input.targetStatus === 'implemented' ? ['diff'] :
      input.targetStatus === 'tested' ? ['test'] : input.targetStatus === 'validated' ? ['review'] : [];
    const ids = evidence.filter((item) => item.commitSha.toLowerCase() === input.commitSha.toLowerCase() &&
      (requiredEvidence.length === 0 || requiredEvidence.includes(item.kind)) &&
      item.outcome === 'passed' && isEvidenceFresh(item, input.commitSha, input.now)).map((item) => item.id).sort();
    const event: LifecycleTransition = { id: [workItemId, next.revision, input.targetStatus].join(':'),
      workItemId, revision: next.revision, eventType: 'transition', fromStatus: snapshot.workItem.status,
      toStatus: input.targetStatus, commitSha: input.commitSha.toLowerCase(), actorId: principal.actorId,
      actorKind: principal.actorKind, reason: input.reason, evidenceIds: ids,
      ...(input.approval ? { approval: input.approval } : {}), createdAt: input.now };
    await this.store.appendTransition(workItemId, input.expectedRevision, next, event);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown lifecycle transition failure';
      try {
        await this.store.appendAudit({ id: randomUUID(), workItemId, expectedRevision: input.expectedRevision,
          requestedStatus: input.targetStatus, commitSha: input.commitSha, actorId: principal.actorId,
          actorKind: principal.actorKind, outcome: 'rejected', reason, createdAt: input.now });
      } catch (auditError) {
        throw new AggregateError([error, auditError], 'Lifecycle transition rejected and audit persistence failed');
      }
      throw error;
    }
    return this.get(workItemId);
  }
  async revise(workItemId: string, principal: LifecyclePrincipal, input: LifecycleRevisionInput): Promise<LifecycleSnapshot> {
    const snapshot = await this.get(workItemId);
    try {
    requireText(principal.actorId, 'Actor id'); requireText(input.reason, 'Revision reason');
    if (input.expectedRevision !== snapshot.workItem.revision) throw new Error('Work item revision conflict');
    if (!FULL_SHA.test(input.commitSha) || input.commitSha.toLowerCase() === snapshot.workItem.commitSha?.toLowerCase()) {
      throw new Error('Revision reset requires a different full commit SHA');
    }
    validTime(input.now, 'Revision time');
    const next: EngineeringWorkItem = { ...snapshot.workItem, status: 'planned', revision: snapshot.workItem.revision + 1,
      commitSha: input.commitSha.toLowerCase(), updatedAt: input.now };
    const event: LifecycleTransition = { id: [workItemId, next.revision, 'revision_reset'].join(':'),
      workItemId, revision: next.revision, eventType: 'revision_reset', fromStatus: snapshot.workItem.status,
      toStatus: 'planned', commitSha: input.commitSha.toLowerCase(), actorId: principal.actorId,
      actorKind: principal.actorKind, reason: input.reason, evidenceIds: [], createdAt: input.now };
    await this.store.appendTransition(workItemId, input.expectedRevision, next, event);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown lifecycle revision failure';
      try {
        await this.store.appendAudit({ id: randomUUID(), workItemId, expectedRevision: input.expectedRevision,
          requestedStatus: 'planned', commitSha: input.commitSha, actorId: principal.actorId,
          actorKind: principal.actorKind, outcome: 'rejected', reason, createdAt: input.now });
      } catch (auditError) {
        throw new AggregateError([error, auditError], 'Lifecycle revision rejected and audit persistence failed');
      }
      throw error;
    }
    return this.get(workItemId);
  }
}
