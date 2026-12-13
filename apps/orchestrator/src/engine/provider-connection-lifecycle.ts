import { z } from 'zod';

export const ProviderConnectionStatusSchema = z.enum([
  'pending',
  'connected',
  'paused',
  'revoked',
  'expired',
]);

/**
 * Deliberately allowlists non-secret metadata. Strict mode rejects tokens,
 * authorization codes, client secrets, private keys, and unknown fields.
 */
export const ProviderConnectionMetadataSchema = z.object({
  creatorId: z.string().min(1).max(128),
  providerId: z.string().regex(/^[a-z][a-z0-9-]{1,62}$/),
  accountLabel: z.string().trim().min(1).max(100),
  grantedScopes: z.array(z.string().regex(/^[a-z][a-z0-9:._-]{1,63}$/)).max(20),
  status: ProviderConnectionStatusSchema,
}).strict().superRefine((value, context) => {
  if (new Set(value.grantedScopes).size !== value.grantedScopes.length) {
    context.addIssue({
      code: 'custom',
      path: ['grantedScopes'],
      message: 'Granted scopes must be unique',
    });
  }
});

export type ProviderConnectionStatus = z.infer<typeof ProviderConnectionStatusSchema>;
export type ProviderConnectionMetadata = z.infer<typeof ProviderConnectionMetadataSchema>;

export type ProviderConnectionTransitionReason =
  | 'creator_mismatch'
  | 'invalid_transition'
  | 'invalid_timestamp';

export type ProviderConnectionTransitionResult =
  | {
      ok: true;
      connection: ProviderConnectionMetadata & { updatedAt: string };
      changed: boolean;
    }
  | { ok: false; reason: ProviderConnectionTransitionReason };

export interface ProviderConnectionTransitionRequest {
  actorCreatorId: string;
  connection: ProviderConnectionMetadata & { updatedAt: string };
  nextStatus: ProviderConnectionStatus;
  occurredAt: string;
}

/**
 * Pure lifecycle state machine. Persistence, authentication, audit writes,
 * and credential invalidation belong to a separately reviewed service layer.
 */
export function transitionProviderConnection(
  request: ProviderConnectionTransitionRequest,
): ProviderConnectionTransitionResult {
  const { actorCreatorId, connection, nextStatus, occurredAt } = request;

  if (!actorCreatorId || actorCreatorId !== connection.creatorId) {
    return { ok: false, reason: 'creator_mismatch' };
  }
  if (!Number.isFinite(Date.parse(occurredAt))) {
    return { ok: false, reason: 'invalid_timestamp' };
  }

  // Repeating the same state is idempotent and does not rewrite timestamps.
  if (connection.status === nextStatus) {
    return { ok: true, connection: { ...connection, grantedScopes: [...connection.grantedScopes] }, changed: false };
  }

  const allowed: Record<ProviderConnectionStatus, readonly ProviderConnectionStatus[]> = {
    pending: ['connected', 'paused', 'revoked', 'expired'],
    connected: ['paused', 'revoked', 'expired'],
    paused: ['connected', 'revoked', 'expired'],
    revoked: [],
    expired: [],
  };

  if (!allowed[connection.status].includes(nextStatus)) {
    return { ok: false, reason: 'invalid_transition' };
  }

  return {
    ok: true,
    connection: {
      ...connection,
      grantedScopes: [...connection.grantedScopes],
      status: nextStatus,
      updatedAt: new Date(occurredAt).toISOString(),
    },
    changed: true,
  };
}
