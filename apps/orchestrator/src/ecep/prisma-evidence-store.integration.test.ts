import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { EvidenceRegistry, type EvidenceRecord } from './evidence-registry.js';
import { PrismaEvidenceStore } from './prisma-evidence-store.js';

const enabled = process.env.ECEP_RUN_POSTGRES_INTEGRATION === '1';
const firstClient = new PrismaClient();
const secondClient = new PrismaClient();
const evidenceIds: string[] = [];
const gateIds: string[] = [];

afterAll(async () => {
  if (enabled) {
    if (gateIds.length) await firstClient.qualityGateResult.deleteMany({ where: { gateId: { in: gateIds } } });
    if (evidenceIds.length) await firstClient.evidenceRecord.deleteMany({ where: { id: { in: evidenceIds } } });
  }
  await Promise.all([firstClient.$disconnect(), secondClient.$disconnect()]);
});

describe.runIf(enabled)('PostgreSQL evidence persistence integration', () => {
  it('persists evidence and quality gate results across independent Prisma clients', async () => {
    const id = 'ecep-integration-' + randomUUID();
    const gateId = 'ecep-integration-gate-' + randomUUID();
    const commitSha = randomBytes(20).toString('hex');
    evidenceIds.push(id);
    gateIds.push(gateId);

    const record: EvidenceRecord = {
      id,
      kind: 'test',
      outcome: 'passed',
      commitSha,
      source: 'postgresql-integration-test',
      observedAt: new Date(Date.now() - 1_000).toISOString(),
      summary: 'PostgreSQL evidence persistence integration',
    };

    const firstRegistry = new EvidenceRegistry(new PrismaEvidenceStore(firstClient));
    await firstRegistry.record(record);

    // A separate PrismaClient models a fresh process with no in-memory state.
    const restartedRegistry = new EvidenceRegistry(new PrismaEvidenceStore(secondClient));
    expect(await restartedRegistry.listForCommit(commitSha)).toEqual([record]);

    const gate = await restartedRegistry.evaluate(
      { id: gateId, name: 'PostgreSQL persistence', requiredKinds: ['test'] },
      commitSha,
      new Date().toISOString(),
    );
    expect(gate.status).toBe('passed');

    const finalRegistry = new EvidenceRegistry(new PrismaEvidenceStore(new PrismaClient()));
    try {
      expect(await finalRegistry.listGateResults(gateId, commitSha)).toEqual([gate]);
    } finally {
      // The third client is deliberately short-lived to model another restart.
      // Disconnect is handled explicitly to avoid leaking a connection pool.
      await (finalRegistry as unknown as { store: { prisma?: PrismaClient } }).store?.prisma?.$disconnect?.();
    }
  });
});
