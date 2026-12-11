import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { CreatorIntelligenceService } from './creator-intelligence-service.js';

function database() {
  const db: any = {
    creatorProfile: { findUnique: vi.fn(), upsert: vi.fn().mockResolvedValue({ id: 'profile-a' }) },
    creatorGoal: { findMany: vi.fn().mockResolvedValue([]), create: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 0 }), deleteMany: vi.fn().mockResolvedValue({ count: 0 }), findFirst: vi.fn() },
    creatorConstraint: { findMany: vi.fn().mockResolvedValue([]), create: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 0 }), deleteMany: vi.fn().mockResolvedValue({ count: 0 }), findFirst: vi.fn() },
    creatorPreference: { findMany: vi.fn().mockResolvedValue([]), upsert: vi.fn(), deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    creatorMemory: { findMany: vi.fn().mockResolvedValue([]), create: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 0 }), findFirst: vi.fn() },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  db.$transaction = vi.fn(async (operation: (tx: any) => Promise<unknown>) => operation(db));
  return db;
}

describe('Creator Intelligence ownership boundaries', () => {
  it('scopes profile lookup and upsert to the supplied Creator', async () => {
    const db = database();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    await service.getProfile('creator-a');
    expect(db.creatorProfile.findUnique).toHaveBeenCalledWith({ where: { creatorId: 'creator-a' } });
    await service.updateProfile('creator-a', { vision: 'A vision' });
    expect(db.creatorProfile.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { creatorId: 'creator-a' },
      create: expect.objectContaining({ creatorId: 'creator-a' }),
    }));
  });

  it.each([
    ['goal update', 'creatorGoal', 'updateMany', (service: CreatorIntelligenceService) => service.updateGoal('creator-a', 'guessed-b', { title: 'Changed' })],
    ['goal delete', 'creatorGoal', 'deleteMany', (service: CreatorIntelligenceService) => service.deleteGoal('creator-a', 'guessed-b')],
    ['constraint update', 'creatorConstraint', 'updateMany', (service: CreatorIntelligenceService) => service.updateConstraint('creator-a', 'guessed-b', { active: false })],
    ['constraint delete', 'creatorConstraint', 'deleteMany', (service: CreatorIntelligenceService) => service.deleteConstraint('creator-a', 'guessed-b')],
    ['preference delete', 'creatorPreference', 'deleteMany', (service: CreatorIntelligenceService) => service.deletePreference('creator-a', 'guessed-b')],
    ['memory update', 'creatorMemory', 'updateMany', (service: CreatorIntelligenceService) => service.updateMemory('creator-a', 'guessed-b', { pinned: true })],
    ['memory archive', 'creatorMemory', 'updateMany', (service: CreatorIntelligenceService) => service.deleteMemory('creator-a', 'guessed-b')],
   ])('%s cannot mutate another Creator record by guessed ID', async (_label, delegateName, mutationName, operation) => {
    const db = database();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    await expect(operation(service)).rejects.toBeInstanceOf(AuthError);
    const delegate = db[delegateName as keyof typeof db] as unknown as {
      updateMany?: ReturnType<typeof vi.fn>;
      deleteMany?: ReturnType<typeof vi.fn>;
    };
    const mutation = delegate[mutationName as 'updateMany' | 'deleteMany'];
    expect(mutation).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'guessed-b', creatorId: 'creator-a' }),
    }));
  });

  it('scopes preference upsert by the composite Creator-and-key identity', async () => {
    const db = database();
    db.creatorPreference.upsert.mockResolvedValue({ id: 'pref-a' });
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    await service.upsertPreference('creator-a', { key: 'language', value: 'id' });
    expect(db.creatorPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { creatorId_key: { creatorId: 'creator-a', key: 'language' } },
      create: expect.objectContaining({ creatorId: 'creator-a' }),
    }));
  });

  it('scopes every context snapshot query to the requesting Creator', async () => {
    const db = database();
    const service = new CreatorIntelligenceService(db as unknown as PrismaClient);
    await service.buildContext('creator-a');
    expect(db.creatorProfile.findUnique).toHaveBeenCalledWith({ where: { creatorId: 'creator-a' } });
    for (const delegate of [db.creatorGoal, db.creatorConstraint, db.creatorPreference, db.creatorMemory]) {
      expect(delegate.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ creatorId: 'creator-a' }),
      }));
    }
  });
});
