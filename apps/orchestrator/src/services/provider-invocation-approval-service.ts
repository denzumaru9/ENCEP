import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';

const ID = /^[a-z][a-z0-9-]{1,62}$/;
const CAPABILITY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]*$/;
const HASH = /^[a-f0-9]{64}$/;
const MIN_TTL_MS = 30_000;
const MAX_TTL_MS = 10 * 60_000;

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Stores one-time, short-lived approvals for a specific Creator, connection,
 * capability, and canonical request hash. The raw bearer token is returned
 * only once and is never persisted or written to audit metadata.
 *
 * This service records approval only; it does not execute provider calls.
 */
export class ProviderInvocationApprovalService {
  constructor(private readonly db: PrismaClient) {}

  async create(
    creatorId: string,
    connectionId: string,
    capabilityId: string,
    requestHash: string,
    expiresAt = new Date(Date.now() + 5 * 60_000),
    now = new Date(),
  ) {
    if (!creatorId || !connectionId || !ID.test(capabilityId.split('.')[0] ?? '') ||
        !CAPABILITY.test(capabilityId) || !HASH.test(requestHash)) {
      throw new AuthError('Invalid invocation approval binding', 400);
    }
    if (!(now instanceof Date) || !Number.isFinite(now.getTime()) ||
        !(expiresAt instanceof Date) || !Number.isFinite(expiresAt.getTime())) {
      throw new AuthError('Invalid approval timestamp', 400);
    }
    const ttl = expiresAt.getTime() - now.getTime();
    if (ttl < MIN_TTL_MS || ttl > MAX_TTL_MS) {
      throw new AuthError('Approval expiry must be between 30 seconds and 10 minutes', 400);
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = digest(token);
    const approval = await this.db.$transaction(async (tx) => {
      const connection = await tx.providerConnection.findFirst({
        where: { id: connectionId, creatorId, status: 'CONNECTED' },
        select: { id: true, providerId: true },
      });
      if (!connection) throw new AuthError('Active provider connection not found', 404);
      if (!capabilityId.startsWith(`${connection.providerId}.`)) {
        throw new AuthError('Capability does not belong to the connected provider', 400);
      }

      const created = await tx.providerInvocationApproval.create({
        data: { creatorId, connectionId, capabilityId, requestHash, tokenHash, expiresAt },
        select: { id: true, expiresAt: true },
      });
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'provider_invocation_approval.create',
          outcome: 'success',
          metadata: { approvalId: created.id, connectionId, capabilityId, expiresAt: expiresAt.toISOString() },
        },
      });
      return created;
    }, { isolationLevel: 'Serializable' });

    return { approvalId: approval.id, approvalToken: token, expiresAt: approval.expiresAt };
  }

  async consume(
    creatorId: string,
    connectionId: string,
    capabilityId: string,
    requestHash: string,
    approvalToken: string,
    now = new Date(),
  ) {
    if (!creatorId || !connectionId || !CAPABILITY.test(capabilityId) ||
        !HASH.test(requestHash) || typeof approvalToken !== 'string' ||
        approvalToken.length < 32 || approvalToken.length > 128 ||
        !(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new AuthError('Invalid invocation approval', 400);
    }

    return this.db.$transaction(async (tx) => {
      const connection = await tx.providerConnection.findFirst({
        where: { id: connectionId, creatorId, status: 'CONNECTED' },
        select: { id: true, providerId: true },
      });
      if (!connection) throw new AuthError('Active provider connection not found', 404);
      if (!capabilityId.startsWith(`${connection.providerId}.`)) {
        throw new AuthError('Capability does not belong to the connected provider', 400);
      }

      const consumed = await tx.providerInvocationApproval.updateMany({
        where: {
          creatorId,
          connectionId,
          capabilityId,
          requestHash,
          tokenHash: digest(approvalToken),
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new AuthError('Approval is invalid, expired, mismatched, or already consumed', 409);
      }

      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'provider_invocation_approval.consume',
          outcome: 'success',
          metadata: { connectionId, capabilityId },
        },
      });
      return { approved: true as const };
    }, { isolationLevel: 'Serializable' });
  }
}
