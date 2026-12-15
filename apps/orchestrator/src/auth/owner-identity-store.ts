import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';

export interface OwnerBootstrapInput {
  providerUserId: string;
  providerLogin: string;
  expectedOwnerGithubId: string;
  now: Date;
}

export interface OwnerSessionInput {
  ownerIdentityId: string;
  token: string;
  csrfToken: string;
  expiresAt: Date;
  now: Date;
}

export interface OwnerSessionPrincipal {
  sessionId: string;
  ownerIdentityId: string;
  providerUserId: string;
  providerLogin: string;
  stepUpAt: Date | null;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function requireValue(value: string, name: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(name + ' is required');
  }
}

/**
 * Persistence boundary for owner identity. OAuth and WebAuthn handlers must
 * validate provider assertions before calling these methods. This store never
 * treats a client-supplied actor ID or the legacy shared socket token as proof.
 */
export class OwnerIdentityStore {
  constructor(private readonly prisma: PrismaClient) {}

  async bootstrapGithubOwner(input: OwnerBootstrapInput) {
    requireValue(input.providerUserId, 'GitHub user ID');
    requireValue(input.providerLogin, 'GitHub login');
    requireValue(input.expectedOwnerGithubId, 'Configured owner GitHub ID');
    if (!/^\d+$/.test(input.providerUserId) || !/^\d+$/.test(input.expectedOwnerGithubId)) {
      throw new Error('GitHub user IDs must be numeric provider IDs');
    }
    if (input.providerUserId !== input.expectedOwnerGithubId) {
      await this.prisma.ownerAuthAudit.create({ data: {
        id: randomUUID(), providerUserId: input.providerUserId, action: 'owner_bootstrap',
        outcome: 'rejected', reason: 'GitHub account is not the configured repository owner', createdAt: input.now,
      } });
      throw new Error('GitHub account is not authorized to bootstrap the ENCEP owner');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.ownerIdentity.findUnique({ where: { singletonKey: 'primary' } });
        if (existing) throw new Error('Owner identity has already been initialized');
        const identity = await tx.ownerIdentity.create({ data: {
          singletonKey: 'primary', provider: 'github', providerUserId: input.providerUserId,
          providerLogin: input.providerLogin, status: 'active', verifiedAt: input.now,
          createdAt: input.now, updatedAt: input.now,
        } });
        await tx.ownerAuthAudit.create({ data: {
          id: randomUUID(), ownerIdentityId: identity.id, providerUserId: input.providerUserId,
          action: 'owner_bootstrap', outcome: 'success', reason: 'First owner identity initialized from verified GitHub OAuth',
          createdAt: input.now,
        } });
        return identity;
      });
    } catch (error) {
      await this.prisma.ownerAuthAudit.create({ data: {
        id: randomUUID(), providerUserId: input.providerUserId, action: 'owner_bootstrap',
        outcome: 'rejected', reason: 'Owner bootstrap rejected: identity already initialized or concurrent bootstrap won',
        createdAt: input.now,
      } });
      throw error;
    }
  }

  async getOwner() {
    return this.prisma.ownerIdentity.findUnique({ where: { singletonKey: 'primary' } });
  }

  async createSession(input: OwnerSessionInput): Promise<void> {
    requireValue(input.token, 'Session token');
    requireValue(input.csrfToken, 'CSRF token');
    if (input.expiresAt.getTime() <= input.now.getTime()) throw new Error('Session expiry must be in the future');
    await this.prisma.ownerSession.create({ data: {
      ownerIdentityId: input.ownerIdentityId,
      tokenHash: sha256(input.token),
      csrfTokenHash: sha256(input.csrfToken),
      expiresAt: input.expiresAt,
      createdAt: input.now,
      lastSeenAt: input.now,
    } });
  }

  async resolveSession(token: string, now = new Date()): Promise<OwnerSessionPrincipal | null> {
    if (!token) return null;
    const session = await this.prisma.ownerSession.findUnique({
      where: { tokenHash: sha256(token) },
      include: { ownerIdentity: true },
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now.getTime() ||
      session.ownerIdentity.status !== 'active') return null;
    // Re-check the persisted session in the write itself. A revoke/expiry that
    // wins the race after findUnique must prevent this request from resolving
    // an authenticated principal.
    const refreshed = await this.prisma.ownerSession.updateMany({
      where: {
        id: session.id,
        tokenHash: sha256(token),
        revokedAt: null,
        expiresAt: { gt: now },
        ownerIdentity: { is: { status: 'active' } },
      },
      data: { lastSeenAt: now },
    });
    if (refreshed.count !== 1) return null;
    return {
      sessionId: session.id,
      ownerIdentityId: session.ownerIdentity.id,
      providerUserId: session.ownerIdentity.providerUserId,
      providerLogin: session.ownerIdentity.providerLogin,
      stepUpAt: session.stepUpAt,
    };
  }

  /** Verify the CSRF token paired with a persisted owner session. */
  async verifyCsrfToken(sessionId: string, token: string): Promise<boolean> {
    if (!sessionId || typeof token !== 'string' || token.length < 16 || token.length > 512) {
      return false;
    }
    const session = await this.prisma.ownerSession.findFirst({
      where: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() },
        ownerIdentity: { is: { status: 'active' } } },
      select: { csrfTokenHash: true },
    });
    if (!session || !/^[a-f0-9]{64}$/.test(session.csrfTokenHash)) return false;
    const supplied = Buffer.from(sha256(token), 'hex');
    const expected = Buffer.from(session.csrfTokenHash, 'hex');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  async revokeSession(token: string, now = new Date()): Promise<boolean> {
    if (!token) return false;
    const result = await this.prisma.ownerSession.updateMany({
      where: { tokenHash: sha256(token), revokedAt: null },
      data: { revokedAt: now },
    });
    return result.count === 1;
  }

  async createChallenge(input: {
    ownerIdentityId?: string;
    challenge: string;
    purpose: 'oauth' | 'passkey_registration' | 'passkey_authentication' | 'step_up';
    expiresAt: Date;
    now: Date;
  }): Promise<void> {
    requireValue(input.challenge, 'Challenge');
    if (input.purpose !== 'oauth' && !input.ownerIdentityId) {
      throw new Error('Owner identity is required for passkey and step-up challenges');
    }
    if (input.purpose === 'oauth' && input.ownerIdentityId) {
      throw new Error('OAuth state challenges must not be bound to an existing owner session');
    }
    if (input.expiresAt.getTime() <= input.now.getTime()) throw new Error('Challenge expiry must be in the future');
    await this.prisma.ownerAuthChallenge.create({ data: {
      ownerIdentityId: input.ownerIdentityId,
      challengeHash: sha256(input.challenge),
      purpose: input.purpose,
      expiresAt: input.expiresAt,
      createdAt: input.now,
    } });
  }

  /** Atomic one-time consume prevents challenge replay across concurrent requests. */
  async consumeChallenge(
    challenge: string,
    purpose: 'oauth' | 'passkey_registration' | 'passkey_authentication' | 'step_up',
    now = new Date(),
    ownerIdentityId?: string,
  ): Promise<boolean> {
    if (!challenge) return false;
    if (purpose !== 'oauth' && !ownerIdentityId) return false;
    if (purpose === 'oauth' && ownerIdentityId) return false;
    const result = await this.prisma.ownerAuthChallenge.updateMany({
      where: {
        challengeHash: sha256(challenge), purpose, ownerIdentityId: ownerIdentityId ?? null,
        consumedAt: null, expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
    return result.count === 1;
  }
}
