import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { OwnerIdentityStore } from './owner-identity-store.js';

describe('OwnerIdentityStore challenge ownership', () => {
  it('requires an owner identity when creating passkey and step-up challenges', async () => {
    const create = vi.fn();
    const store = new OwnerIdentityStore({ ownerAuthChallenge: { create } } as unknown as PrismaClient);
    const base = {
      challenge: 'random-challenge-value',
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      now: new Date('2026-12-14T00:00:00Z'),
    };

    await expect(store.createChallenge({ ...base, purpose: 'step_up' }))
      .rejects.toThrow(/Owner identity is required/);
    await expect(store.createChallenge({
      ...base, purpose: 'passkey_registration',
    })).rejects.toThrow(/Owner identity is required/);
    expect(create).not.toHaveBeenCalled();
  });

  it('atomically consumes a passkey challenge only within its owner identity', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const store = new OwnerIdentityStore({
      ownerAuthChallenge: { updateMany },
    } as unknown as PrismaClient);
    const now = new Date('2026-12-14T00:00:00Z');

    await expect(store.consumeChallenge(
      'random-challenge-value', 'step_up', now, 'owner-123',
    )).resolves.toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        challengeHash: expect.any(String),
        purpose: 'step_up',
        ownerIdentityId: 'owner-123',
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
  });

  it('fails closed when a passkey challenge has no owner or OAuth is owner-bound', async () => {
    const updateMany = vi.fn();
    const store = new OwnerIdentityStore({
      ownerAuthChallenge: { updateMany },
    } as unknown as PrismaClient);

    await expect(store.consumeChallenge('challenge', 'step_up')).resolves.toBe(false);
    await expect(store.consumeChallenge(
      'challenge', 'oauth', new Date(), 'owner-123',
    )).resolves.toBe(false);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('keeps OAuth state challenges unbound to an owner identity', async () => {
    const create = vi.fn().mockResolvedValue({});
    const store = new OwnerIdentityStore({
      ownerAuthChallenge: { create },
    } as unknown as PrismaClient);

    await store.createChallenge({
      challenge: 'oauth-state',
      purpose: 'oauth',
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      now: new Date('2026-12-14T00:00:00Z'),
    });

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        challengeHash: expect.any(String),
        purpose: 'oauth',
        ownerIdentityId: undefined,
      }),
    });
  });
});


describe('OwnerIdentityStore session resolution', () => {
  it('fails closed when the session is revoked or expires between lookup and refresh', async () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const session = {
      id: 'session-1',
      tokenHash: 'stored-hash',
      revokedAt: null,
      expiresAt: new Date('2026-12-14T13:00:00Z'),
      stepUpAt: null,
      ownerIdentity: {
        id: 'owner-1',
        providerUserId: '12345',
        providerLogin: 'owner',
        status: 'active',
      },
    };
    const findUnique = vi.fn().mockResolvedValue(session);
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const store = new OwnerIdentityStore({
      ownerSession: { findUnique, updateMany },
    } as unknown as PrismaClient);

    await expect(store.resolveSession('session-token', now)).resolves.toBeNull();
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'session-1',
        tokenHash: expect.any(String),
        revokedAt: null,
        expiresAt: { gt: now },
        ownerIdentity: { is: { status: 'active' } },
      },
      data: { lastSeenAt: now },
    });
  });
});
