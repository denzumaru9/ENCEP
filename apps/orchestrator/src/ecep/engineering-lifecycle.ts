import type { EvidenceRecord, QualityGateResult } from './evidence-registry.js';

export const ENGINEERING_STATUSES = [
  'planned',
  'implemented',
  'tested',
  'validated',
  'accepted',
] as const;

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
  fromStatus: EngineeringStatus;
  toStatus: EngineeringStatus;
  commitSha: string;
  actorId: string;
  actorKind: LifecycleActorKind;
  reason: string;
  evidenceIds: string[];
  approvalId?: string;
  createdAt: string;
}

export interface LifecycleSnapshot {
  workItem: EngineeringWorkItem;
  transitions: LifecycleTransition[];
}

export interface LifecycleTransitionInput {
  expectedRevision: number;
  targetStatus: EngineeringStatus;
  commitSha: string;
  actorId: string;
  actorKind: LifecycleActorKind;
  reason: string;
  evidence: EvidenceRecord[];
  gateResults?: QualityGateResult[];
  approval?: LifecycleApproval;
  now: string;
}

export interface LifecycleStore {
  getSnapshot(workItemId: string): Promise<LifecycleSnapshot | null>;
  /** Must compare the expected revision and append the transition atomically. */
  appendTransition(
    workItemId: string,
    expectedRevision: number,
    next: EngineeringWorkItem,
    transition: LifecycleTransition,
  ): Promise<void>;
}

const FULL_SHA = /^[a-f0-9]{40}$/i;
const NEXT: Record<EngineeringStatus, EngineeringStatus | null> = {
  planned: 'implemented',
  implemented: 'tested',
  tested: 'validated',
  validated: 'accepted',
  accepted: null,
};

function requireText(value: string, label: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(label + ' must not be empty');
  }
}

function isFreshPassingEvidence(
  evidence: EvidenceRecord[],
  kind: EvidenceRecord['kind'],
  commitSha: string,
  now: string,
): EvidenceRecord[] {
  return evidence.filter((item) =>
    item.kind === kind &&
    item.outcome === 'passed' &&
    item.commitSha.toLowerCase() === commitSha.toLowerCase() &&
    Date.parse(item.observedAt) <= Date.parse(now));
}

export function validateLifecycleTransition(
  current: EngineeringWorkItem,
  input: LifecycleTransitionInput,
): void {
  requireText(current.id, 'Work item id');
  requireText(input.actorId, 'Actor id');
  requireText(input.reason, 'Transition reason');
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision !== current.revision) {
    throw new Error('Work item revision conflict');
  }
  if (!FULL_SHA.test(input.commitSha)) throw new Error('Transition requires a full commit SHA');
  if (!Number.isFinite(Date.parse(input.now))) throw new Error('Transition time must be valid');
  if (input.targetStatus !== NEXT[current.status]) {
    throw new Error('Illegal lifecycle transition: ' + current.status + ' -> ' + input.targetStatus);
  }

  if (current.status !== 'planned' && current.commitSha?.toLowerCase() !== input.commitSha.toLowerCase()) {
    throw new Error('Commit changed; create a new work item revision before continuing lifecycle');
  }

  if (input.targetStatus === 'implemented' &&
      isFreshPassingEvidence(input.evidence, 'diff', input.commitSha, input.now).length === 0) {
    throw new Error('implemented requires passing diff evidence for the target commit');
  }
  if (input.targetStatus === 'tested' &&
      isFreshPassingEvidence(input.evidence, 'test', input.commitSha, input.now).length === 0) {
    throw new Error('tested requires passing test evidence for the target commit');
  }
  if (input.targetStatus === 'validated') {
    const passingGate = (input.gateResults ?? []).some((gate) =>
      gate.status === 'passed' &&
      gate.commitSha.toLowerCase() === input.commitSha.toLowerCase() &&
      Date.parse(gate.evaluatedAt) <= Date.parse(input.now));
    if (!passingGate) throw new Error('validated requires a passing quality gate for the target commit');
    if (isFreshPassingEvidence(input.evidence, 'review', input.commitSha, input.now).length === 0) {
      throw new Error('validated requires passing review evidence for the target commit');
    }
  }
  if (input.targetStatus === 'accepted') {
    const approval = input.approval;
    if (input.actorKind !== 'project_owner' || !approval ||
        approval.action !== 'accept' ||
        approval.workItemId !== current.id ||
        approval.revision !== current.revision ||
        approval.commitSha.toLowerCase() !== input.commitSha.toLowerCase() ||
        approval.approvedBy !== input.actorId ||
        !Number.isFinite(Date.parse(approval.approvedAt)) ||
        Date.parse(approval.approvedAt) > Date.parse(input.now)) {
      throw new Error('accepted requires explicit project-owner approval bound to this item, revision, and commit');
    }
  }
}

export class EngineeringLifecycle {
  constructor(private readonly store: LifecycleStore) {}

  async get(workItemId: string): Promise<LifecycleSnapshot> {
    const snapshot = await this.store.getSnapshot(workItemId);
    if (!snapshot) throw new Error('Unknown work item: ' + workItemId);
    return snapshot;
  }

  async transition(workItemId: string, input: LifecycleTransitionInput): Promise<LifecycleSnapshot> {
    const snapshot = await this.get(workItemId);
    validateLifecycleTransition(snapshot.workItem, input);

    const next: EngineeringWorkItem = {
      ...snapshot.workItem,
      status: input.targetStatus,
      revision: snapshot.workItem.revision + 1,
      commitSha: input.commitSha.toLowerCase(),
      updatedAt: input.now,
    };
    const transition: LifecycleTransition = {
      id: [workItemId, next.revision, input.targetStatus].join(':'),
      workItemId,
      revision: next.revision,
      fromStatus: snapshot.workItem.status,
      toStatus: input.targetStatus,
      commitSha: input.commitSha.toLowerCase(),
      actorId: input.actorId,
      actorKind: input.actorKind,
      reason: input.reason,
      evidenceIds: input.evidence
        .filter((item) => item.commitSha.toLowerCase() === input.commitSha.toLowerCase())
        .map((item) => item.id)
        .sort(),
      ...(input.approval ? { approvalId: input.approval.id } : {}),
      createdAt: input.now,
    };
    await this.store.appendTransition(workItemId, input.expectedRevision, next, transition);
    return this.get(workItemId);
  }
}
