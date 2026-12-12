import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { AuthError, CreatorAuthService } from './creator-auth-service.js';

function makeDb() {
  const creator = {
    id: 'creator-1',
    email: 'creator@example.com',
    displayName: 'Creator',
    passwordHash: '',
    disabledAt: null,
    createdAt: new Date(),
  };
  const tx = {
    creator: { count: vi.fn().mockResolvedValue(0), create: vi.fn(async ({ data }: any) => ({ ...creator, ...data })) },
    creatorAuthSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    creatorPermission: { createMany: vi.fn().mockResolvedValue({ count: 6 }), upsert: vi.fn().mockResolvedValue({}) },
    creatorSafetyState: { create: vi.fn().mockResolvedValue({}) },
    creatorRecoveryCode: { createMany: vi.fn().mockResolvedValue({ count: 10 }) },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const db = {
    $transaction: vi.fn(async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx)),
    creator: { count: vi.fn(async () => 0), findUnique: vi.fn(async () => null) },
    creatorAuthSession: {
      create: vi.fn().mockResolvedValue({ id: 'auth-session-1' }),
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockResolvedValue({ id: 'auth-session-1', creatorId: 'creator-1' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([{ id: 'auth-session-1', createdAt: new Date(), lastUsedAt: new Date(), expiresAt: new Date(Date.now() + 10000) }]),
    },
    creatorPermission: { findUnique: vi.fn(async (): Promise<{ granted: boolean } | null> => ({ granted: true })) },
    creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
    creatorRecoveryCode: { findFirst: vi.fn().mockResolvedValue(null), updateMany: vi.fn().mockResolvedValue({ count: 1 }), deleteMany: vi.fn().mockResolvedValue({ count: 0 }), createMany: vi.fn().mockResolvedValue({ count: 10 }) },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  return { db, tx, creator };
}

describe('CreatorAuthService', () => {
  it('registers a creator with safe defaults and issues a verifiable session', async () => {
    const { db, tx } = makeDb();
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters', false, 'test-bootstrap-token-with-at-least-32-characters');
    const result = await service.register({
      email: 'CREATOR@example.com',
      displayName: 'Creator',
      password: 'a-long-unique-creator-password',
      bootstrapToken: 'test-bootstrap-token-with-at-least-32-characters',
    });
    expect(result.creator.email).toBe('creator@example.com');
    expect(result.accessToken).toBeTruthy();
    expect(result.recoveryCodes).toHaveLength(10);
    expect(tx.creatorRecoveryCode.createMany).toHaveBeenCalled();
    expect(tx.creator.create).toHaveBeenCalled();
    expect(tx.creatorPermission.createMany).toHaveBeenCalled();
    expect(await service.authenticate(result.accessToken)).toEqual({
      creatorId: 'creator-1',
      sessionId: 'auth-session-1',
    });
    expect(db.creatorAuthSession.create).toHaveBeenCalled();
  });

  it('rejects short passwords and missing permissions by default', async () => {
    const { db } = makeDb();
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    await expect(service.register({ email: 'x@example.com', displayName: 'X', password: 'short' }))
      .rejects.toBeInstanceOf(AuthError);
    db.creatorPermission.findUnique.mockResolvedValueOnce(null);
    await expect(service.requirePermission('creator-1', 'billing', 'write'))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  it('blocks creator commands while emergency stop is active', async () => {
    const { db } = makeDb();
    db.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    await expect(service.assertNotEmergencyStopped('creator-1'))
      .rejects.toMatchObject({ statusCode: 423 });
  });

  it('lists and revokes only sessions belonging to the creator', async () => {
    const { db, tx } = makeDb();
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    const sessions = await service.listSessions('creator-1', 'auth-session-1');
    expect(sessions[0]?.current).toBe(true);
    await service.revokeSession('creator-1', 'auth-session-1');
    expect(tx.creatorAuthSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'auth-session-1', creatorId: 'creator-1', revokedAt: null },
    }));
  });

  it('keeps session revocation and its audit entry in one transaction', async () => {
    const { db, tx } = makeDb();
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    tx.securityAuditLog.create.mockRejectedValueOnce(new Error('audit store unavailable'));
    await expect(service.revokeSession('creator-1', 'auth-session-1')).rejects.toThrow('audit store unavailable');
    expect(tx.creatorAuthSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'auth-session-1', creatorId: 'creator-1', revokedAt: null },
    }));
    expect(tx.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-1', action: 'creator.session.revoke' }),
    }));
  });

  it('allows creator permission changes but protects the emergency security control', async () => {
    const { db, tx } = makeDb();
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    await service.updatePermission('creator-1', 'session', 'create', false);
    await service.updatePermission('creator-1', 'opportunity', 'manage', false);
    expect(tx.creatorPermission.upsert).toHaveBeenCalledTimes(2);
    expect(tx.creatorPermission.upsert).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { creatorId_resource_action: { creatorId: 'creator-1', resource: 'opportunity', action: 'manage' } },
      update: { granted: false },
    }));
    await expect(service.updatePermission('creator-1', 'security', 'manage', false))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  it('keeps permission changes and their audit entry in one transaction', async () => {
    const { db, tx } = makeDb();
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    tx.securityAuditLog.create.mockRejectedValueOnce(new Error('audit store unavailable'));
    await expect(service.updatePermission('creator-1', 'opportunity', 'manage', false))
      .rejects.toThrow('audit store unavailable');
    expect(tx.creatorPermission.upsert).toHaveBeenCalled();
    expect(tx.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'creator.permission.update' }),
    }));
  });

  it('rejects refresh-token replay when atomic rotation loses a race', async () => {
    const { db, creator } = makeDb();
    db.creatorAuthSession.findUnique.mockResolvedValueOnce({
      id: 'old-session', creatorId: 'creator-1', revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000), creator: { ...creator, disabledAt: null },
    });
    db.creatorAuthSession.updateMany.mockResolvedValueOnce({ count: 0 });
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    await expect(service.refresh('a-valid-looking-refresh-token')).rejects.toMatchObject({ statusCode: 401 });
  });
  it('closes creator registration after the first owner account by default', async () => {
    const { db, tx } = makeDb();
    tx.creator.count.mockResolvedValueOnce(1);
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters');
    await expect(service.register({ email: 'second@example.com', displayName: 'Second', password: 'another-long-password-123' }))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(tx.creator.create).not.toHaveBeenCalled();
  });

  it('reports registration open only before the first creator exists', async () => {
    const { db } = makeDb();
    const service = new CreatorAuthService(db as unknown as PrismaClient, 'test-auth-secret-with-at-least-32-characters', false, 'test-bootstrap-token-with-at-least-32-characters');
    expect(await service.isRegistrationOpen()).toBe(true);
    db.creator.count.mockResolvedValueOnce(1);
    expect(await service.isRegistrationOpen()).toBe(false);
  });
});
