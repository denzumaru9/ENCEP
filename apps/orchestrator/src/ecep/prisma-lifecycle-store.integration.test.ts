import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { EngineeringLifecycle, type LifecyclePrincipal } from './engineering-lifecycle.js';
import { PrismaLifecycleStore } from './prisma-lifecycle-store.js';
import { EvidenceRegistry } from './evidence-registry.js';
import { PrismaEvidenceStore } from './prisma-evidence-store.js';

const enabled = process.env.ECEP_RUN_POSTGRES_INTEGRATION === '1';
const writer = new PrismaClient();
const competingWriter = new PrismaClient();
const reader = new PrismaClient();
const workItemIds: string[] = [];
const evidenceIds: string[] = [];

afterAll(async () => {
  if (enabled && workItemIds.length) {
    await writer.evidenceRecord.deleteMany({ where: { id: { in: evidenceIds } } });
    await writer.engineeringLifecycleAudit.deleteMany({ where: { workItemId: { in: workItemIds } } });
    await writer.engineeringLifecycleTransition.deleteMany({ where: { workItemId: { in: workItemIds } } });
    await writer.engineeringWorkItem.deleteMany({ where: { id: { in: workItemIds } } });
  }
  await Promise.all([writer.$disconnect(), competingWriter.$disconnect(), reader.$disconnect()]);
});

describe.runIf(enabled)('PostgreSQL engineering lifecycle integration', () => {
  it('persists state/history across clients and serializes concurrent transitions', async () => {
    const id = 'ecep-lifecycle-' + randomUUID();
    const sha = 'c'.repeat(40);
    workItemIds.push(id);
    const owner = { isProjectOwner: async (principal: LifecyclePrincipal) => principal.actorId === 'ci-owner' && principal.actorKind === 'project_owner' };
    const contributor: LifecyclePrincipal = { actorId: 'ci-contributor', actorKind: 'contributor' };
    const registry = new EvidenceRegistry(new PrismaEvidenceStore(writer));
    const diffId = 'diff-' + id;
    evidenceIds.push(diffId);
    await registry.record({ id: diffId, kind: 'diff', outcome: 'passed', commitSha: sha,
      source: 'postgresql-lifecycle-integration', observedAt: new Date(Date.now() - 500).toISOString(), summary: 'Diff evidence' });
    const first = new EngineeringLifecycle(new PrismaLifecycleStore(writer), owner, registry);
    await first.create({ id, title: 'Durable lifecycle integration', now: new Date().toISOString() });

    await first.transition(id, contributor, {
      expectedRevision: 0, targetStatus: 'implemented', commitSha: sha, reason: 'integration diff exists',
      now: new Date().toISOString(),
    });

    const restarted = new EngineeringLifecycle(new PrismaLifecycleStore(reader), owner, registry);
    expect((await restarted.get(id)).workItem.status).toBe('implemented');
    expect((await restarted.get(id)).transitions).toHaveLength(1);

    const testId = 'test-' + id;
    evidenceIds.push(testId);
    await registry.record({ id: testId, kind: 'test', outcome: 'passed', commitSha: sha,
      source: 'postgresql-lifecycle-integration', observedAt: new Date(Date.now() - 100).toISOString(), summary: 'Test evidence' });
    const nextInput = {
      expectedRevision: 1, targetStatus: 'tested' as const, commitSha: sha, reason: 'integration tests passed',
      now: new Date().toISOString(),
    };
    const second = new EngineeringLifecycle(new PrismaLifecycleStore(competingWriter), owner, registry);
    const results = await Promise.allSettled([restarted.transition(id, contributor, nextInput), second.transition(id, contributor, nextInput)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

    const recovered = await new EngineeringLifecycle(new PrismaLifecycleStore(reader), owner, registry).get(id);
    expect(recovered.workItem).toMatchObject({ status: 'tested', revision: 2, commitSha: sha });
    expect(recovered.transitions.map((event) => event.toStatus)).toEqual(['implemented', 'tested']);
    expect(recovered.auditRecords).toHaveLength(1);
  });
});
