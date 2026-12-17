import { describe, expect, it, vi } from 'vitest';
import { OwnerLifecycleAuthorizer } from './owner-lifecycle-authorizer.js';
import { ownerStepUpContextHash } from './owner-identity-store.js';

describe('OwnerLifecycleAuthorizer', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');

  it('requires an active primary owner and recent step-up on the exact active session', async () => {
    const ownerIdentity = { findFirst: vi.fn(async (): Promise<{ id: string } | null> => ({ id: 'owner-1' })) };
    const ownerSession = { findFirst: vi.fn(async () => ({ id: 'session-1' })) };
    const authorizer = new OwnerLifecycleAuthorizer({
      ownerIdentity, ownerSession,
    } as never, () => now);
    const context = { workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40) };

    await expect(authorizer.isProjectOwner({
      actorId: 'owner-1', actorKind: 'project_owner', sessionId: 'session-1',
    }, context)).resolves.toBe(true);
    expect(ownerSession.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'session-1',
        ownerIdentityId: 'owner-1',
        revokedAt: null,
        expiresAt: { gt: now },
        stepUpAt: {
          gte: new Date(now.getTime() - 5 * 60 * 1000),
          lte: now,
        },
        stepUpContextHash: ownerStepUpContextHash(context),
      },
      select: { id: true },
    });
  });

  it('rejects missing session context, inactive owners, and sessions without fresh step-up', async () => {
    const ownerIdentity = { findFirst: vi.fn(async (): Promise<{ id: string } | null> => ({ id: 'owner-1' })) };
    const ownerSession = { findFirst: vi.fn(async () => null) };
    const authorizer = new OwnerLifecycleAuthorizer({
      ownerIdentity, ownerSession,
    } as never, () => now);
    const context = { workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40) };

    await expect(authorizer.isProjectOwner({
      actorId: 'owner-1', actorKind: 'project_owner',
    }, context)).resolves.toBe(false);
    await expect(authorizer.isProjectOwner({
      actorId: 'owner-1', actorKind: 'project_owner', sessionId: 'stale-session',
    }, context)).resolves.toBe(false);
    ownerIdentity.findFirst.mockResolvedValueOnce(null);
    await expect(authorizer.isProjectOwner({
      actorId: 'owner-1', actorKind: 'project_owner', sessionId: 'session-1',
    }, context)).resolves.toBe(false);
    expect(ownerSession.findFirst).toHaveBeenCalledTimes(1);
  });

  it('rejects non-owner principals without querying persistence', async () => {
    const ownerIdentity = { findFirst: vi.fn() };
    const ownerSession = { findFirst: vi.fn() };
    const authorizer = new OwnerLifecycleAuthorizer({
      ownerIdentity, ownerSession,
    } as never, () => now);
    const context = { workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40) };
    await expect(authorizer.isProjectOwner({
      actorId: 'contributor-1', actorKind: 'contributor', sessionId: 'session-1',
    }, context)).resolves.toBe(false);
    expect(ownerIdentity.findFirst).not.toHaveBeenCalled();
    expect(ownerSession.findFirst).not.toHaveBeenCalled();
  });
});
