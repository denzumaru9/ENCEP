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
}

export interface OwnerStepUpContext {
  workItemId: string;
  revision: number;
  commitSha: string;
}

export function ownerStepUpContextHash(context: OwnerStepUpContext): string {
  if (!context.workItemId || !Number.isInteger(context.revision) || context.revision < 0 ||
      !/^[a-f0-9]{40}$/i.test(context.commitSha)) {
    throw new Error('Invalid owner step-up context');
  }
  return sha256(JSON.stringify([
    context.workItemId,
    context.revision,
    context.commitSha.toLowerCase(),
  ]));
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

  /** Atomically consumes a native OAuth handoff code bound to the app's PKCE verifier. */
  async consumeNativeHandoff(code: string, codeChallenge: string, now = new Date()): Promise<string | null> {
    if (!code || !/^[A-Za-z0-9_-]{43}$/.test(code) ||
        !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) return null;
    return this.prisma.$transaction(async (tx) => {
      const challenge = await tx.ownerAuthChallenge.findUnique({
        where: { challengeHash: sha256(code) },
      });
      if (!challenge || challenge.purpose !== 'oauth' || !challenge.ownerIdentityId ||
          challenge.consumedAt || challenge.expiresAt.getTime() <= now.getTime() ||
          challenge.contextHash !== codeChallenge) return null;
      const consumed = await tx.ownerAuthChallenge.updateMany({
        where: {
          id: challenge.id,
          purpose: 'oauth',
          contextHash: codeChallenge,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      return consumed.count === 1 ? challenge.ownerIdentityId : null;
    });
  }

  /** One-time adoption of pre-auth workspace sessions by the sole configured primary owner. */
  async claimUnownedWorkspaceSessions(ownerIdentityId: string): Promise<number> {
    const result = await this.prisma.session.updateMany({
      where: { ownerIdentityId: null },
      data: { ownerIdentityId },
    });
    return result.count;
  }

  /** Adopt legacy creator resources for the sole configured primary owner after verified sign-in. */
  async claimUnownedCreatorResources(ownerIdentityId: string): Promise<{
    projects: number;
    tasks: number;
    conversations: number;
  }> {
    return this.prisma.$transaction(async (tx) => {
      const [projects, tasks, conversations] = await Promise.all([
        tx.project.updateMany({ where: { ownerIdentityId: null }, data: { ownerIdentityId } }),
        tx.task.updateMany({ where: { ownerIdentityId: null }, data: { ownerIdentityId } }),
        tx.conversation.updateMany({ where: { ownerIdentityId: null }, data: { ownerIdentityId } }),
      ]);
      return {
        projects: projects.count,
        tasks: tasks.count,
        conversations: conversations.count,
      };
    });
  }

  async recordAuthAudit(input: {
    ownerIdentityId?: string;
    providerUserId?: string;
    credentialId?: string;
    scope?: string;
    targetId?: string;
    targetRevision?: number;
    targetCommitSha?: string;
    action: string;
    outcome: 'success' | 'rejected';
    reason: string;
    now?: Date;
  }): Promise<void> {
    await this.prisma.ownerAuthAudit.create({ data: {
      ownerIdentityId: input.ownerIdentityId,
      providerUserId: input.providerUserId,
      credentialId: input.credentialId,
      scope: input.scope,
      targetId: input.targetId,
      targetRevision: input.targetRevision,
      targetCommitSha: input.targetCommitSha,
      action: input.action,
      outcome: input.outcome,
      reason: input.reason.slice(0, 240),
      createdAt: input.now ?? new Date(),
    } });
  }

  async getPasskeys(ownerIdentityId: string) {
    return this.prisma.ownerPasskey.findMany({ where: { ownerIdentityId }, orderBy: { createdAt: 'asc' } });
  }

  async getPasskeyByCredentialId(credentialId: string) {
    return this.prisma.ownerPasskey.findUnique({ where: { credentialId } });
  }

  async savePasskey(input: {
    ownerIdentityId: string;
    credentialId: string;
    publicKey: Uint8Array;
    signCount: number;
    transports: string[];
    deviceType: string;
    backedUp: boolean;
    now: Date;
  }): Promise<void> {
    await this.prisma.ownerPasskey.create({ data: {
      ownerIdentityId: input.ownerIdentityId,
      credentialId: input.credentialId,
      publicKey: Buffer.from(input.publicKey),
      signCount: BigInt(input.signCount),
      transports: input.transports,
      deviceType: input.deviceType,
      backedUp: input.backedUp,
      createdAt: input.now,
    } });
  }

  async updatePasskeyCounter(credentialId: string, signCount: number, now = new Date()): Promise<void> {
    await this.prisma.ownerPasskey.update({ where: { credentialId }, data: {
      signCount: BigInt(signCount), lastUsedAt: now,
    } });
  }

  async verifyCsrfToken(sessionToken: string, csrfToken: string, now = new Date()): Promise<boolean> {
    if (!sessionToken || !csrfToken) return false;
    const session = await this.prisma.ownerSession.findUnique({ where: { tokenHash: sha256(sessionToken) } });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now.getTime()) return false;
    const expected = Buffer.from(session.csrfTokenHash, 'hex');
    const supplied = Buffer.from(sha256(csrfToken), 'hex');
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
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
    await this.prisma.ownerSession.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    return {
      sessionId: session.id,
      ownerIdentityId: session.ownerIdentity.id,
      providerUserId: session.ownerIdentity.providerUserId,
      providerLogin: session.ownerIdentity.providerLogin,
    };
  }

  async revokeSession(token: string, now = new Date()): Promise<boolean> {
    if (!token) return false;
    const result = await this.prisma.ownerSession.updateMany({
      where: { tokenHash: sha256(token), revokedAt: null },
      data: { revokedAt: now },
    });
    return result.count === 1;
  }

  /** Mark the current unrevoked owner session as recently re-authenticated. */
  async markSessionStepUp(token: string, contextHash: string, now = new Date()): Promise<boolean> {
    if (!token) return false;
    const result = await this.prisma.ownerSession.updateMany({
      where: { tokenHash: sha256(token), revokedAt: null, expiresAt: { gt: now } },
      data: { stepUpAt: now, stepUpContextHash: contextHash, lastSeenAt: now },
    });
    return result.count === 1;
  }

  async createChallenge(input: {
    ownerIdentityId?: string;
    challenge: string;
    purpose: 'oauth' | 'passkey_registration' | 'passkey_authentication' | 'step_up';
    contextHash?: string;
    sessionId?: string;
    expiresAt: Date;
    now: Date;
  }): Promise<void> {
    requireValue(input.challenge, 'Challenge');
    if (input.expiresAt.getTime() <= input.now.getTime()) throw new Error('Challenge expiry must be in the future');
    await this.prisma.ownerAuthChallenge.create({ data: {
      ownerIdentityId: input.ownerIdentityId,
      challengeHash: sha256(input.challenge),
      contextHash: input.contextHash,
      sessionId: input.sessionId,
      purpose: input.purpose,
      expiresAt: input.expiresAt,
      createdAt: input.now,
    } });
  }

  /** Atomic one-time consume prevents challenge replay across concurrent requests. */
  async consumeChallenge(challenge: string, purpose: 'oauth' | 'passkey_registration' | 'passkey_authentication' | 'step_up', now = new Date(), ownerIdentityId?: string, contextHash?: string, sessionId?: string): Promise<boolean> {
    if (!challenge) return false;
    const result = await this.prisma.ownerAuthChallenge.updateMany({
      where: { challengeHash: sha256(challenge), purpose, contextHash: contextHash ?? null, sessionId: sessionId ?? null, consumedAt: null, expiresAt: { gt: now }, ...(ownerIdentityId ? { ownerIdentityId } : {}) },
      data: { consumedAt: now },
    });
    return result.count === 1;
  }
}
