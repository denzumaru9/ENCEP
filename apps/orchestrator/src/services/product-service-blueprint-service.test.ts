import { describe, expect, it, vi } from 'vitest';
import { Prisma, type PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { ProductServiceBlueprintService } from './product-service-blueprint-service.js';

function database() {
  const opportunityRecord = { findFirst: vi.fn() };
  const tx = {
    creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
    opportunityRecord,
    productServiceBlueprint: {
      create: vi.fn().mockResolvedValue({ id: 'blueprint-1', status: 'NEEDS_REVIEW' }),
      findFirst: vi.fn().mockResolvedValue({ id: 'blueprint-1', status: 'NEEDS_REVIEW' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const db = {
    opportunityRecord,
    productServiceBlueprint: tx.productServiceBlueprint,
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  return { db, tx };
}

const input = {
  kind: 'SERVICE',
  title: 'Service draft',
  customerSegment: 'Local customers',
  problemStatement: 'A documented customer problem.',
  desiredOutcome: 'A clearly described outcome.',
  creatorAssumptions: ['Scheduling preference is not yet verified.'],
};

describe('ProductServiceBlueprintService', () => {
  it('creates a review-only blueprint from approved current evidence and audits it', async () => {
    const { db, tx } = database();
    db.opportunityRecord.findFirst.mockResolvedValue({
      id: 'opp-1',
      reviewStatus: 'REVIEWED',
      evidenceReferences: [{
        evidenceReference: {
          id: 'evidence-current', excerpt: 'A source-backed excerpt.',
          record: { freshnessState: 'CURRENT', source: { policyState: 'APPROVED' } },
        },
      }, {
        evidenceReference: {
          id: 'evidence-stale', excerpt: 'Old excerpt.',
          record: { freshnessState: 'STALE', source: { policyState: 'APPROVED' } },
        },
      }],
    });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await service.create('creator-a', 'opp-1', input);
    expect(tx.opportunityRecord.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'opp-1', creatorId: 'creator-a' },
    }));
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
    expect(db.opportunityRecord.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'opp-1', creatorId: 'creator-a' },
    }));
    const data = tx.productServiceBlueprint.create.mock.calls[0]![0].data;
    expect(data.creatorId).toBe('creator-a');
    expect(data.opportunityId).toBe('opp-1');
    expect(data.status).toBe('NEEDS_REVIEW');
    expect(data.evidenceSnapshot).toEqual([{ id: 'evidence-current', excerpt: 'A source-backed excerpt.' }]);
    expect(tx.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'product_service_blueprint.create' }),
    }));
  });

  it('blocks blueprint creation inside the transaction when emergency stop is active', async () => {
    const { db, tx } = database();
    db.opportunityRecord.findFirst.mockResolvedValue({ id: 'opp-1', reviewStatus: 'REVIEWED', evidenceReferences: [] });
    tx.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'opp-1', input)).rejects.toMatchObject({ statusCode: 423 });
    expect(tx.opportunityRecord.findFirst).not.toHaveBeenCalled();
    expect(tx.productServiceBlueprint.create).not.toHaveBeenCalled();
    expect(tx.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('blocks blueprint review inside the transaction when emergency stop is active', async () => {
    const { db, tx } = database();
    tx.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'blueprint-1', { status: 'APPROVED_FOR_PLANNING' })).rejects.toMatchObject({ statusCode: 423 });
    expect(tx.productServiceBlueprint.updateMany).not.toHaveBeenCalled();
    expect(tx.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('requires a Creator-reviewed opportunity before creating a blueprint', async () => {
    const { db, tx } = database();
    db.opportunityRecord.findFirst.mockResolvedValue({
      id: 'opp-1',
      reviewStatus: 'PENDING',
      evidenceReferences: [],
    });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'opp-1', input))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(tx.productServiceBlueprint.create).not.toHaveBeenCalled();
    expect(tx.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('rejects malformed Creator assumptions before opening a database transaction', async () => {
    const invalidValues = [
      [42],
      [''],
      ['   '],
      ['x'.repeat(1001)],
    ];
    for (const creatorAssumptions of invalidValues) {
      const { db } = database();
      const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
      await expect(service.create('creator-a', 'opp-1', { ...input, creatorAssumptions }))
        .rejects.toMatchObject({ statusCode: 400 });
      expect(db.$transaction).not.toHaveBeenCalled();
    }
  });

  it('does not reveal opportunities owned by another Creator', async () => {
    const { db } = database();
    db.opportunityRecord.findFirst.mockResolvedValue(null);
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'foreign-opportunity', input))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  it('requires an existing Creator-owned blueprint and prevents reviewing incomplete drafts', async () => {
    const { db, tx } = database();
    tx.productServiceBlueprint.findFirst.mockResolvedValue({ id: 'blueprint-1', status: 'INCOMPLETE' });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'blueprint-1', { status: 'APPROVED_FOR_PLANNING' }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(tx.productServiceBlueprint.updateMany).not.toHaveBeenCalled();
  });


  it('uses a conditional state transition so a concurrent archive cannot be approved', async () => {
    const { db, tx } = database();
    tx.productServiceBlueprint.updateMany.mockResolvedValueOnce({ count: 0 });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'blueprint-1', { status: 'APPROVED_FOR_PLANNING' }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(tx.productServiceBlueprint.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'blueprint-1', creatorId: 'creator-a', status: { notIn: ['INCOMPLETE', 'ARCHIVED'] } },
    }));
    expect(tx.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('rejects unknown fields and invalid review states', async () => {
    const { db } = database();
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'opp-1', { ...input, creatorId: 'attacker' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(service.review('creator-a', 'blueprint-1', { status: 'PUBLISHED' }))
      .rejects.toMatchObject({ statusCode: 400 });
  });
});
