import type { Prisma, PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { transitionProviderConnection } from '../engine/provider-connection-lifecycle.js';

const PROVIDERS = /^[a-z][a-z0-9-]{1,62}$/;
const SCOPE = /^[a-z][a-z0-9:._-]{1,63}$/;

function requestObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AuthError('Request body must be a JSON object', 400);
  }
  return input as Record<string, unknown>;
}

function rejectUnknown(body: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw new AuthError(`Unknown provider connection field: ${key}`, 400);
  }
}

function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw new AuthError(`${field} must be text`, 400);
  const result = value.trim();
  if (!result || result.length > max) throw new AuthError(`${field} is required or too long`, 400);
  return result;
}

function scopes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20 ||
      value.some((scope) => typeof scope !== 'string' || !SCOPE.test(scope))) {
    throw new AuthError('grantedScopes must contain at most 20 valid scope identifiers', 400);
  }
  if (new Set(value).size !== value.length) throw new AuthError('grantedScopes must be unique', 400);
  return [...value];
}

function statusToDb(status: 'pending' | 'connected' | 'paused' | 'revoked' | 'expired') {
  return status.toUpperCase() as 'PENDING' | 'CONNECTED' | 'PAUSED' | 'REVOKED' | 'EXPIRED';
}

function statusFromDb(status: string): 'pending' | 'connected' | 'paused' | 'revoked' | 'expired' {
  return status.toLowerCase() as 'pending' | 'connected' | 'paused' | 'revoked' | 'expired';
}

export class ProviderConnectionService {
  constructor(private readonly db: PrismaClient) {}

  async create(creatorId: string, input: unknown) {
    const body = requestObject(input);
    rejectUnknown(body, ['providerId', 'accountLabel', 'grantedScopes']);
    const providerId = requiredText(body.providerId, 'providerId', 63);
    if (!PROVIDERS.test(providerId)) throw new AuthError('providerId is invalid', 400);
    const accountLabel = requiredText(body.accountLabel, 'accountLabel', 100);
    const grantedScopes = scopes(body.grantedScopes ?? []);

    try {
      return await this.db.$transaction(async (tx) => {
        const connection = await tx.providerConnection.create({
          data: { creatorId, providerId, accountLabel, grantedScopes, status: 'PENDING' },
          select: {
            id: true, providerId: true, accountLabel: true, grantedScopes: true,
            status: true, connectedAt: true, revokedAt: true, createdAt: true, updatedAt: true,
          },
        });
        await tx.securityAuditLog.create({
          data: {
            creatorId,
            action: 'provider_connection.create',
            outcome: 'success',
            metadata: { connectionId: connection.id, providerId, initialStatus: 'PENDING' },
          },
        });
        return connection;
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
        throw new AuthError('A connection with this provider and account label already exists', 409);
      }
      throw error;
    }
  }

  async list(creatorId: string) {
    return this.db.$transaction(async (tx) => {
      const connections = await tx.providerConnection.findMany({
        where: { creatorId },
        select: {
          id: true, providerId: true, accountLabel: true, grantedScopes: true,
          status: true, connectedAt: true, revokedAt: true, createdAt: true, updatedAt: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 50,
      });
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'provider_connection.list',
          outcome: 'success',
          metadata: { resultCount: connections.length },
        },
      });
      return connections;
    });
  }

  async transition(
    creatorId: string,
    connectionId: string,
    nextStatus: 'connected' | 'paused' | 'revoked' | 'expired',
    occurredAt = new Date(),
  ) {
    if (!(occurredAt instanceof Date) || !Number.isFinite(occurredAt.getTime())) {
      throw new AuthError('Invalid transition timestamp', 400);
    }
    return this.db.$transaction(async (tx) => {
      const current = await tx.providerConnection.findFirst({
        where: { id: connectionId, creatorId },
      });
      if (!current) throw new AuthError('Provider connection not found', 404);

      const decision = transitionProviderConnection({
        actorCreatorId: creatorId,
        connection: {
          creatorId: current.creatorId,
          providerId: current.providerId,
          accountLabel: current.accountLabel,
          grantedScopes: current.grantedScopes,
          status: statusFromDb(current.status),
          updatedAt: current.updatedAt.toISOString(),
        },
        nextStatus,
        occurredAt: occurredAt.toISOString(),
      });
      if (!decision.ok) {
        throw new AuthError(
          decision.reason === 'invalid_transition'
            ? 'Provider connection transition is not allowed'
            : 'Provider connection transition was rejected',
          409,
        );
      }

      if (!decision.changed) {
        return tx.providerConnection.findFirst({
          where: { id: connectionId, creatorId },
          select: {
            id: true, providerId: true, accountLabel: true, grantedScopes: true,
            status: true, connectedAt: true, revokedAt: true, createdAt: true, updatedAt: true,
          },
        });
      }

      const data: Prisma.ProviderConnectionUpdateManyMutationInput = {
        status: statusToDb(nextStatus),
        ...(nextStatus === 'connected' ? { connectedAt: occurredAt, revokedAt: null } : {}),
        ...(nextStatus === 'revoked' ? { revokedAt: occurredAt } : {}),
      };
      const changed = await tx.providerConnection.updateMany({
        where: { id: connectionId, creatorId, status: current.status, updatedAt: current.updatedAt },
        data,
      });
      if (changed.count !== 1) throw new AuthError('Provider connection changed concurrently; retry the request', 409);

      const connection = await tx.providerConnection.findFirst({
        where: { id: connectionId, creatorId },
        select: {
          id: true, providerId: true, accountLabel: true, grantedScopes: true,
          status: true, connectedAt: true, revokedAt: true, createdAt: true, updatedAt: true,
        },
      });
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: nextStatus === 'revoked' ? 'provider_connection.revoke' : 'provider_connection.status.update',
          outcome: 'success',
          metadata: { connectionId, previousStatus: current.status, nextStatus: statusToDb(nextStatus) },
        },
      });
      return connection;
    });
  }

  async revoke(creatorId: string, connectionId: string, occurredAt = new Date()) {
    return this.transition(creatorId, connectionId, 'revoked', occurredAt);
  }
}
