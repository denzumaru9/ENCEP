import { describe, expect, it } from 'vitest';
import {
  ProviderConnectionMetadataSchema,
  transitionProviderConnection,
  type ProviderConnectionMetadata,
} from './provider-connection-lifecycle.js';

const base: ProviderConnectionMetadata & { updatedAt: string } = {
  creatorId: 'creator-a',
  providerId: 'github',
  accountLabel: 'Work repository',
  grantedScopes: ['repositories:read'],
  status: 'pending',
  updatedAt: '2026-12-11T12:00:00.000Z',
};

describe('ProviderConnectionMetadataSchema', () => {
  it('accepts bounded non-secret connection metadata', () => {
    const { updatedAt: _updatedAt, ...metadata } = base;
    expect(ProviderConnectionMetadataSchema.safeParse(metadata).success).toBe(true);
  });

  it('rejects secret-bearing or unknown fields', () => {
    expect(ProviderConnectionMetadataSchema.safeParse({
      ...base,
      accessToken: 'must-never-be-stored',
    }).success).toBe(false);
    expect(ProviderConnectionMetadataSchema.safeParse({
      ...base,
      refreshToken: 'must-never-be-stored',
    }).success).toBe(false);
  });

  it('rejects duplicate or malformed scopes and oversized metadata', () => {
    expect(ProviderConnectionMetadataSchema.safeParse({
      ...base,
      grantedScopes: ['repositories:read', 'repositories:read'],
    }).success).toBe(false);
    expect(ProviderConnectionMetadataSchema.safeParse({
      ...base,
      grantedScopes: ['not a scope'],
    }).success).toBe(false);
    expect(ProviderConnectionMetadataSchema.safeParse({
      ...base,
      accountLabel: 'x'.repeat(101),
    }).success).toBe(false);
  });
});

describe('transitionProviderConnection', () => {
  const transition = (
    status: ProviderConnectionMetadata['status'],
    nextStatus: ProviderConnectionMetadata['status'],
    actorCreatorId = 'creator-a',
  ) => transitionProviderConnection({
    actorCreatorId,
    connection: { ...base, status },
    nextStatus,
    occurredAt: '2026-12-11T13:00:00.000Z',
  });

  it('allows pending to connect and paused to reconnect', () => {
    expect(transition('pending', 'connected')).toMatchObject({
      ok: true, changed: true, connection: { status: 'connected' },
    });
    expect(transition('paused', 'connected')).toMatchObject({
      ok: true, changed: true, connection: { status: 'connected' },
    });
  });

  it('allows pause, revoke, and expiry from non-terminal states', () => {
    for (const status of ['pending', 'connected', 'paused'] as const) {
      for (const nextStatus of ['paused', 'revoked', 'expired'] as const) {
        if (status === 'paused' && nextStatus === 'paused') continue;
        expect(transition(status, nextStatus)).toMatchObject({ ok: true, changed: true });
      }
    }
  });

  it('makes revocation and expiry terminal', () => {
    for (const status of ['revoked', 'expired'] as const) {
      expect(transition(status, 'connected')).toEqual({ ok: false, reason: 'invalid_transition' });
      expect(transition(status, 'paused')).toEqual({ ok: false, reason: 'invalid_transition' });
    }
  });

  it('is idempotent for repeated transitions without changing updatedAt', () => {
    const result = transitionProviderConnection({
      actorCreatorId: 'creator-a',
      connection: { ...base, status: 'revoked' },
      nextStatus: 'revoked',
      occurredAt: '2026-12-11T13:00:00.000Z',
    });
    expect(result).toMatchObject({ ok: true, changed: false });
    if (result.ok) expect(result.connection.updatedAt).toBe(base.updatedAt);
  });

  it('rejects cross-Creator state changes', () => {
    expect(transition('pending', 'connected', 'creator-b')).toEqual({
      ok: false, reason: 'creator_mismatch',
    });
  });

  it('rejects invalid timestamps', () => {
    const result = transitionProviderConnection({
      actorCreatorId: 'creator-a',
      connection: base,
      nextStatus: 'connected',
      occurredAt: 'not-a-date',
    });
    expect(result).toEqual({ ok: false, reason: 'invalid_timestamp' });
  });

  it('does not expose mutable scope-array references', () => {
    const result = transition('pending', 'connected');
    if (!result.ok) throw new Error('Expected successful transition');
    result.connection.grantedScopes.push('admin:all');
    expect(base.grantedScopes).toEqual(['repositories:read']);
  });
});
