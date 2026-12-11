import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { CreatorIntelligenceService } from './creator-intelligence-service.js';

function createDatabase() {
  const db: any = {
    creatorProfile: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({ id: 'profile-1' }) },
    creatorGoal: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'low', priority: 'LOW', sortOrder: 0, createdAt: new Date('2026-01-01') },
        { id: 'critical', priority: 'CRITICAL', sortOrder: 5, createdAt: new Date('2026-01-02') },
        { id: 'high', priority: 'HIGH', sortOrder: 0, createdAt: new Date('2026-01-03') },
      ]),
      create: vi.fn().mockResolvedValue({ id: 'goal-1', title: 'Sustainable income' }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    creatorConstraint: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn().mockResolvedValue({ count: 1 }), findFirst: vi.fn() },
    creatorPreference: { findMany: vi.fn().mockResolvedValue([]), upsert: vi.fn() },
    creatorMemory: { findMany: vi.fn().mockResolvedValue([]), create: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }), findFirst: vi.fn() },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  db.$transaction = vi.fn(async (operation: (tx: any) => Promise<unknown>) => operation(db));
  return db;
}

describe('CreatorIntelligenceService', () => {
  it('sorts active goals by explicit priority in a deterministic context snapshot', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);

    const context = await service.buildContext('creator-a');

    expect(context.activeGoals.map((goal) => goal.id)).toEqual(['critical', 'high', 'low']);
    expect(context.creatorId).toBe('creator-a');
    expect(context.precedence).toBe('EXPLICIT_CREATOR_INSTRUCTIONS_OVERRIDE_INFERRED_CONTEXT');
    expect(db.creatorGoal.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { creatorId: 'creator-a', status: 'ACTIVE' },
      take: 20,
    }));
  });

  it('creates a goal only for the supplied authenticated creator and audits the mutation', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);

    const result = await service.createGoal('creator-a', {
      title: 'Build sustainable income',
      priority: 'HIGH',
      desiredOutcome: 'Predictable monthly revenue',
    });

    expect(result.id).toBe('goal-1');
    expect(db.creatorGoal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', title: 'Build sustainable income', priority: 'HIGH' }),
    }));
    expect(db.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        creatorId: 'creator-a',
        action: 'creator_context.goal.create',
        outcome: 'success',
        metadata: { recordId: 'goal-1' },
      }),
    }));
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('requires clarification when explicit constraints contradict each other and supersedes inferred conflicts', async () => {
    const db = createDatabase();
    db.creatorConstraint.findMany.mockResolvedValue([
      { id: 'budget-a', category: 'BUDGET', value: '100000', provenance: 'EXPLICIT', confidence: 1, active: true },
      { id: 'budget-b', category: 'BUDGET', value: '200000', provenance: 'EXPLICIT', confidence: 1, active: true },
      { id: 'budget-inferred', category: 'BUDGET', value: '500000', provenance: 'INFERRED', confidence: 0.4, active: true },
    ]);
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);

    const context = await service.buildContext('creator-a');

    expect(context.clarificationRequired).toBe(true);
    expect(context.warnings.some((warning) => warning.includes('Contradictory explicit constraints'))).toBe(true);
    expect(context.warnings.some((warning) => warning.includes('inferred BUDGET') && warning.includes('superseded'))).toBe(true);
  });

  it('does not update a goal when the guessed ID is not owned by the authenticated creator', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);

    await expect(service.updateGoal('creator-a', 'goal-owned-by-b', { title: 'Attempted overwrite' }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(db.creatorGoal.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'goal-owned-by-b', creatorId: 'creator-a' },
    }));
  });

  it('rejects unknown constraint mutation fields before database access', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    await expect(service.updateConstraint('creator-a', 'constraint-1', {
      active: false, creatorId: 'creator-b',
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorConstraint.updateMany).not.toHaveBeenCalled();
  });

  it('rejects unknown preference fields before database access', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    await expect(service.upsertPreference('creator-a', {
      key: 'language', value: 'id', creatorId: 'creator-b',
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorPreference.upsert).not.toHaveBeenCalled();
  });

  it('rejects unknown memory mutation fields before database access', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    await expect(service.updateMemory('creator-a', 'memory-1', {
      pinned: true, creatorId: 'creator-b',
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorMemory.updateMany).not.toHaveBeenCalled();
  });

  it('rejects credential-like memory instead of persisting it', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);

    await expect(service.createMemory('creator-a', {
      category: 'notes',
      content: 'My API key is abc123',
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorMemory.create).not.toHaveBeenCalled();
  });

  it('rejects token-shaped secret values even when no credential label is present', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    const tokenLikeValue = `sk-proj-${'A'.repeat(24)}`;
    await expect(service.createMemory('creator-a', {
      category: 'notes', content: tokenLikeValue,
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorMemory.create).not.toHaveBeenCalled();
  });

  it('rejects invalid goal priorities before writing to the database', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);

    await expect(service.createGoal('creator-a', {
      title: 'Invalid goal',
      priority: 'URGENT',
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorGoal.create).not.toHaveBeenCalled();
  });
  it('rejects credential-like text in profile and goal free-text fields', async () => {
    const db = createDatabase();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);

    await expect(service.updateProfile('creator-a', {
      vision: 'My password is not safe to store here',
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorProfile.upsert).not.toHaveBeenCalled();

    await expect(service.createGoal('creator-a', {
      title: 'A normal goal',
      description: 'Use this API key for the integration',
    })).rejects.toBeInstanceOf(AuthError);
    expect(db.creatorGoal.create).not.toHaveBeenCalled();
  });

});
