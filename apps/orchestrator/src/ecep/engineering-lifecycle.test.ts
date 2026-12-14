import { describe, expect, it } from 'vitest';
import {
  EngineeringLifecycle, type EngineeringWorkItem, type LifecycleSnapshot, type LifecycleStore,
  type LifecycleTransition, type LifecycleAuditRecord, type LifecycleTransitionInput, type LifecycleEvidenceSource, type LifecyclePrincipal, type LifecycleRevisionInput,
} from './engineering-lifecycle.js';
import type { EvidenceRecord, QualityGateResult } from './evidence-registry.js';

const sha = 'a'.repeat(40);
const nextSha = 'b'.repeat(40);
const thirdSha = 'c'.repeat(40);
const now = '2026-12-14T15:00:00.000Z';
const owner = { isProjectOwner: async (principal: LifecyclePrincipal) => principal.actorId === 'owner-1' && principal.actorKind === 'project_owner' };

class MemoryLifecycleStore implements LifecycleStore {
  private readonly items = new Map<string, EngineeringWorkItem>();
  private readonly events = new Map<string, LifecycleTransition[]>();
  private readonly audits = new Map<string, LifecycleAuditRecord[]>();
  async createWorkItem(item: EngineeringWorkItem): Promise<void> {
    if (this.items.has(item.id)) throw new Error('Duplicate work item');
    this.items.set(item.id, { ...item }); this.events.set(item.id, []); this.audits.set(item.id, []);
  }
  async getSnapshot(id: string): Promise<LifecycleSnapshot | null> {
    const item = this.items.get(id); if (!item) return null;
    return { workItem: { ...item }, transitions: (this.events.get(id) ?? []).map((event) => ({ ...event, evidenceIds: [...event.evidenceIds] })),
      auditRecords: (this.audits.get(id) ?? []).map((audit) => ({ ...audit })) };
  }
  async appendAudit(record: LifecycleAuditRecord): Promise<void> { this.audits.get(record.workItemId)!.push({ ...record }); }
  async appendTransition(id: string, expected: number, next: EngineeringWorkItem, event: LifecycleTransition): Promise<void> {
    const current = this.items.get(id);
    if (!current || current.revision !== expected) throw new Error('Work item revision conflict');
    this.items.set(id, { ...next }); this.events.get(id)!.push({ ...event, evidenceIds: [...event.evidenceIds] });
  }
}
class MemoryEvidenceSource implements LifecycleEvidenceSource {
  readonly evidence: EvidenceRecord[] = [];
  readonly gates: QualityGateResult[] = [];
  async listForCommit(commitSha: string): Promise<EvidenceRecord[]> {
    return this.evidence.filter((item) => item.commitSha.toLowerCase() === commitSha.toLowerCase()).map((item) => ({ ...item }));
  }
  async listGateResults(gateId: string, commitSha: string): Promise<QualityGateResult[]> {
    return this.gates.filter((gate) => gate.gateId === gateId && gate.commitSha.toLowerCase() === commitSha.toLowerCase()).map((gate) => ({ ...gate, evidenceIds: [...gate.evidenceIds] }));
  }
  add(item: EvidenceRecord): void { this.evidence.push(item); }
  addGate(item: QualityGateResult): void { this.gates.push(item); }
}
function evidence(id: string, kind: EvidenceRecord['kind'], overrides: Partial<EvidenceRecord> = {}): EvidenceRecord {
  return { id, kind, outcome: 'passed', commitSha: sha, source: 'vitest', observedAt: '2026-12-14T14:00:00.000Z', summary: id, ...overrides };
}
type TestTransitionInput = LifecycleTransitionInput & LifecyclePrincipal;
function input(targetStatus: LifecycleTransitionInput['targetStatus'], overrides: Partial<TestTransitionInput> = {}): TestTransitionInput {
  return { expectedRevision: 0, targetStatus, commitSha: sha, actorId: 'contributor-1', actorKind: 'contributor',
    reason: 'verified work', now, ...overrides };
}
async function transition(lifecycle: EngineeringLifecycle, workItemId: string, command: TestTransitionInput) {
  const { actorId, actorKind, ...input } = command;
  return lifecycle.transition(workItemId, { actorId, actorKind }, input);
}
async function revise(lifecycle: EngineeringLifecycle, workItemId: string, command: LifecycleRevisionInput & LifecyclePrincipal) {
  const { actorId, actorKind, ...input } = command;
  return lifecycle.revise(workItemId, { actorId, actorKind }, input);
}
async function planned() {
  const store = new MemoryLifecycleStore();
  const source = new MemoryEvidenceSource();
  const lifecycle = new EngineeringLifecycle(store, owner, source);
  await lifecycle.create({ id: 'work-1', title: 'Lifecycle implementation', now });
  return { lifecycle, source };
}
async function reachValidated(lifecycle: EngineeringLifecycle, source: MemoryEvidenceSource) {
  source.add(evidence('diff-1', 'diff'));
  await transition(lifecycle, 'work-1', input('implemented'));
  source.add(evidence('test-1', 'test'));
  await transition(lifecycle, 'work-1', input('tested', { expectedRevision: 1 }));
  const review = evidence('review-1', 'review');
  source.add(review);
  source.addGate({ gateId: 'gate-1', commitSha: sha, status: 'passed', evaluatedAt: now,
    evidenceIds: ['test-1', 'review-1'], missingKinds: [], staleEvidenceIds: [], failedEvidenceIds: [], warningEvidenceIds: [] });
  return transition(lifecycle, 'work-1', input('validated', { expectedRevision: 2, qualityGateId: 'gate-1' }));
}

describe('operational engineering lifecycle', () => {
  it('creates planned work items and advances only through the full sequence', async () => {
    const { lifecycle, source } = await planned();
    expect((await lifecycle.get('work-1')).workItem.status).toBe('planned');
    const validated = await reachValidated(lifecycle, source);
    expect(validated.workItem).toMatchObject({ status: 'validated', revision: 3, commitSha: sha });
    const accepted = await transition(lifecycle, 'work-1', input('accepted', { expectedRevision: 3, actorId: 'owner-1', actorKind: 'project_owner',
      approval: { id: 'approval-1', workItemId: 'work-1', revision: 3, commitSha: sha, action: 'accept', approvedBy: 'owner-1', approvedAt: now } }));
    expect(accepted.workItem.status).toBe('accepted');
    expect(accepted.transitions).toHaveLength(4);
    expect(accepted.transitions[3].approval?.id).toBe('approval-1');
  });

  it('rejects skipped, reversed, and repeated transitions and audits every rejection', async () => {
    const { lifecycle } = await planned();
    await expect(transition(lifecycle, 'work-1', input('tested'))).rejects.toThrow(/Illegal lifecycle transition/);
    await expect(transition(lifecycle, 'work-1', input('validated'))).rejects.toThrow(/Illegal lifecycle transition/);
    expect((await lifecycle.get('work-1')).auditRecords).toHaveLength(2);
  });

  it('requires fresh passing diff and test evidence tied to the exact SHA', async () => {
    const { lifecycle, source } = await planned();
    await expect(transition(lifecycle, 'work-1', input('implemented'))).rejects.toThrow(/diff evidence/);
    source.add(evidence('wrong-sha', 'diff', { commitSha: nextSha }));
    await expect(transition(lifecycle, 'work-1', input('implemented'))).rejects.toThrow(/diff evidence/);
    source.add(evidence('diff-1', 'diff'));
    await transition(lifecycle, 'work-1', input('implemented'));
    source.add(evidence('failed-test', 'test', { outcome: 'failed' }));
    await expect(transition(lifecycle, 'work-1', input('tested', { expectedRevision: 1 }))).rejects.toThrow(/test evidence/);
    source.add(evidence('stale-test', 'test', { observedAt: '2026-12-14T16:00:00.000Z' }));
    await expect(transition(lifecycle, 'work-1', input('tested', { expectedRevision: 1 }))).rejects.toThrow(/test evidence/);
  });

  it('requires a passing exact-SHA quality gate containing fresh review evidence', async () => {
    const { lifecycle, source } = await planned();
    source.add(evidence('diff-1', 'diff'));
    await transition(lifecycle, 'work-1', input('implemented'));
    source.add(evidence('test-1', 'test'));
    await transition(lifecycle, 'work-1', input('tested', { expectedRevision: 1 }));
    source.add(evidence('review-1', 'review'));
    source.addGate({ gateId: 'gate-1', commitSha: sha, status: 'blocked', evaluatedAt: now,
      evidenceIds: ['review-1'], missingKinds: [], staleEvidenceIds: [], failedEvidenceIds: [], warningEvidenceIds: [] });
    await expect(transition(lifecycle, 'work-1', input('validated', { expectedRevision: 2, qualityGateId: 'gate-1' }))).rejects.toThrow(/passing quality gate/);
    source.addGate({ gateId: 'gate-2', commitSha: nextSha, status: 'passed', evaluatedAt: now,
      evidenceIds: ['review-1'], missingKinds: [], staleEvidenceIds: [], failedEvidenceIds: [], warningEvidenceIds: [] });
    await expect(transition(lifecycle, 'work-1', input('validated', { expectedRevision: 2, qualityGateId: 'gate-2' }))).rejects.toThrow(/passing quality gate/);
    source.addGate({ gateId: 'gate-3', commitSha: sha, status: 'passed', evaluatedAt: now,
      evidenceIds: [], missingKinds: [], staleEvidenceIds: [], failedEvidenceIds: [], warningEvidenceIds: [] });
    await expect(transition(lifecycle, 'work-1', input('validated', { expectedRevision: 2, qualityGateId: 'gate-3' }))).rejects.toThrow(/review evidence/);
  });

  it('requires explicit owner authorization and approval bound to item, revision, and SHA', async () => {
    const { lifecycle, source } = await planned();
    await reachValidated(lifecycle, source);
    const approval = { id: 'approval-1', workItemId: 'work-1', revision: 3, commitSha: sha, action: 'accept' as const, approvedBy: 'owner-1', approvedAt: now };
    await expect(transition(lifecycle, 'work-1', input('accepted', { expectedRevision: 3, actorKind: 'project_owner', actorId: 'intruder',
      approval: { ...approval, approvedBy: 'intruder' } }))).rejects.toThrow(/not authorized/);
    await expect(transition(lifecycle, 'work-1', input('accepted', { expectedRevision: 3, actorKind: 'contributor', actorId: 'owner-1', approval }))).rejects.toThrow(/explicit project-owner approval/);
    await expect(transition(lifecycle, 'work-1', input('accepted', { expectedRevision: 3, actorKind: 'project_owner', actorId: 'owner-1',
      approval: { ...approval, revision: 2 } }))).rejects.toThrow(/explicit project-owner approval/);
  });

  it('resets a changed commit to planned and preserves prior transitions as history', async () => {
    const { lifecycle, source } = await planned();
    source.add(evidence('diff-1', 'diff'));
    await transition(lifecycle, 'work-1', input('implemented'));
    const revised = await revise(lifecycle, 'work-1', { expectedRevision: 1, commitSha: nextSha, actorId: 'contributor-1',
      actorKind: 'contributor', reason: 'source changed', now });
    expect(revised.workItem).toMatchObject({ status: 'planned', revision: 2, commitSha: nextSha });
    expect(revised.transitions.map((event) => event.eventType)).toEqual(['transition', 'revision_reset']);
    source.add(evidence('old-test', 'test'));
    await expect(transition(lifecycle, 'work-1', input('implemented', { expectedRevision: 2, commitSha: nextSha }))).rejects.toThrow(/diff evidence/);
  });

  it('uses optimistic revision checks to reject concurrent stale writes', async () => {
    const { lifecycle, source } = await planned();
    source.add(evidence('diff-1', 'diff'));
    const attempt = () => transition(lifecycle, 'work-1', input('implemented'));
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await lifecycle.get('work-1')).auditRecords).toHaveLength(1);
  });

  it('rejects stale expected revisions and unknown work items', async () => {
    const { lifecycle, source } = await planned();
    source.add(evidence('diff', 'diff'));
    await expect(transition(lifecycle, 'work-1', input('implemented', { expectedRevision: 9 }))).rejects.toThrow(/revision conflict/);
    await expect(lifecycle.get('missing')).rejects.toThrow(/Unknown work item/);
  });
});
