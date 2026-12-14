import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { EngineeringLifecycle } from './engineering-lifecycle.js';
import { PrismaLifecycleStore } from './prisma-lifecycle-store.js';

const enabled = process.env.ECEP_RUN_POSTGRES_INTEGRATION === '1';
const writer = new PrismaClient();
const competingWriter = new PrismaClient();
const reader = new PrismaClient();
const workItemIds: string[] = [];

afterAll(async () => {
  if (enabled && workItemIds.length) {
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
    const owner = { isProjectOwner: async () => true };
    const first = new EngineeringLifecycle(new PrismaLifecycleStore(writer), owner);
    await first.create({ id, title: 'Durable lifecycle integration', now: new Date().toISOString() });

    const createdAt = new Date(Date.now() - 500).toISOString();
    await first.transition(id, {
      expectedRevision: 0, targetStatus: 'implemented', commitSha: sha, actorId: 'ci-contributor',
      actorKind: 'contributor', reason: 'integration diff exists',
      evidence: [{ id: 'diff-' + id, kind: 'diff', outcome: 'passed', commitSha: sha,
        source: 'postgresql-lifecycle-integration', observedAt: createdAt, summary: 'Diff evidence' }],
      now: new Date().toISOString(),
    });

    const restarted = new EngineeringLifecycle(new PrismaLifecycleStore(reader), owner);
    expect((await restarted.get(id)).workItem.status).toBe('implemented');
    expect((await restarted.get(id)).transitions).toHaveLength(1);

    const nextInput = {
      expectedRevision: 1, targetStatus: 'tested' as const, commitSha: sha, actorId: 'ci-contributor',
      actorKind: 'contributor' as const, reason: 'integration tests passed',
      evidence: [{ id: 'test-' + id, kind: 'test' as const, outcome: 'passed' as const, commitSha: sha,
        source: 'postgresql-lifecycle-integration', observedAt: new Date(Date.now() - 100).toISOString(), summary: 'Test evidence' }],
      now: new Date().toISOString(),
    };
    const second = new EngineeringLifecycle(new PrismaLifecycleStore(competingWriter), owner);
    const results = await Promise.allSettled([restarted.transition(id, nextInput), second.transition(id, nextInput)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

    const recovered = await new EngineeringLifecycle(new PrismaLifecycleStore(reader), owner).get(id);
    expect(recovered.workItem).toMatchObject({ status: 'tested', revision: 2, commitSha: sha });
    expect(recovered.transitions.map((event) => event.toStatus)).toEqual(['implemented', 'tested']);
    expect(recovered.auditRecords).toHaveLength(1);
  });
});
