import { describe, expect, it, vi } from 'vitest';
import {
  authenticateSocketCredentials,
  disconnectOwnerSessionSockets,
  filterAgentEventsForOwner,
  isTrustedOwnerSocketOrigin,
  loadOwnerAgentStatusSnapshot,
} from './websocket-server.js';
import type { AgentEvent } from '@encep/shared';

describe('WebSocket owner-session authentication', () => {
  const ownerStore = {
    resolveSession: async (token: string) => token === 'valid-owner-session'
      ? { sessionId: 'session-1', ownerIdentityId: 'owner-1', providerUserId: '12345', providerLogin: 'owner' }
      : null,
  };

  it('rejects anonymous connections', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: null,
      ownerIdentityStore: ownerStore as never,
    })).rejects.toThrow('Authentication required');
  });

  it('rejects when the persistent owner-session resolver is unavailable', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: 'valid-owner-session',
      ownerIdentityStore: null,
    })).rejects.toThrow('Owner authentication is unavailable');
  });

  it('resolves a valid owner cookie into a server-created owner principal', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: 'valid-owner-session',
      ownerIdentityStore: ownerStore as never,
    })).resolves.toEqual({
      sessionId: 'session-1',
      actorId: 'owner-1',
      actorKind: 'project_owner',
      providerUserId: '12345',
    });
  });

  it('rejects invalid or expired owner sessions', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: 'invalid-owner-session',
      ownerIdentityStore: ownerStore as never,
    })).rejects.toThrow('Owner session is invalid or expired');
  });
});

describe('WebSocket owner-session revocation', () => {
  it('disconnects only sockets authenticated with the revoked session', () => {
    const disconnectA = vi.fn();
    const disconnectB = vi.fn();
    const disconnectOther = vi.fn();
    const sockets = [
      { data: { ownerPrincipal: { sessionId: 'session-a', actorId: 'owner-a' } }, disconnect: disconnectA },
      { data: { ownerPrincipal: { sessionId: 'session-a', actorId: 'owner-a' } }, disconnect: disconnectB },
      { data: { ownerPrincipal: { sessionId: 'session-b', actorId: 'owner-a' } }, disconnect: disconnectOther },
    ];
    expect(disconnectOwnerSessionSockets(sockets, 'session-a')).toBe(2);
    expect(disconnectA).toHaveBeenCalledWith(true);
    expect(disconnectB).toHaveBeenCalledWith(true);
    expect(disconnectOther).not.toHaveBeenCalled();
    expect(disconnectOwnerSessionSockets(sockets, '')).toBe(0);
  });
});

describe('WebSocket owner-origin policy', () => {
  it('accepts only the configured origin in production', () => {
    expect(isTrustedOwnerSocketOrigin('https://encep.example.test', 'https://encep.example.test', 'production')).toBe(true);
    expect(isTrustedOwnerSocketOrigin('http://localhost:3000', 'https://encep.example.test', 'production')).toBe(false);
    expect(isTrustedOwnerSocketOrigin('https://workspace.app.github.dev', 'https://encep.example.test', 'production')).toBe(false);
  });

  it('fails closed when the trusted origin or runtime mode is not configured', () => {
    expect(isTrustedOwnerSocketOrigin(undefined, undefined, undefined)).toBe(false);
    expect(isTrustedOwnerSocketOrigin('http://localhost:3000', undefined, undefined)).toBe(false);
  });

  it('allows local development origins only in explicit development or test modes', () => {
    expect(isTrustedOwnerSocketOrigin('http://localhost:3000', undefined, 'development')).toBe(true);
    expect(isTrustedOwnerSocketOrigin('https://workspace.app.github.dev', undefined, 'test')).toBe(true);
    expect(isTrustedOwnerSocketOrigin('http://localhost:3000', undefined, 'production')).toBe(false);
  });
});

describe('WebSocket event ownership isolation', () => {
  const event = (ownerIdentityId?: string): AgentEvent => ({
    id: 'event-1',
    agentId: 'agent-1',
    runId: 'run-1',
    seq: 1,
    stream: 'assistant',
    timestamp: 1,
    data: { text: 'private output' },
    ...(ownerIdentityId ? { ownerIdentityId } : {}),
  });

  it('returns only events assigned to the authenticated Creator', () => {
    const events = [event('owner-a'), event('owner-b'), event(), event('owner-a')];
    expect(filterAgentEventsForOwner(events, 'owner-a')).toEqual([events[0], events[3]]);
  });

  it('fails closed for missing owner context', () => {
    expect(filterAgentEventsForOwner([event('owner-a')], '')).toEqual([]);
    expect(filterAgentEventsForOwner([event()], 'owner-a')).toEqual([]);
  });
});


describe('WebSocket owner-scoped agent status snapshot', () => {
  it('queries only agents attached to the authenticated Creator session IDs', async () => {
    const findMany = vi.fn().mockResolvedValue([
      { configId: 'agent-a', status: 'ACTIVE' },
    ]);
    const db = { agent: { findMany } };
    const sessions = [{ sessionId: 'session-a' }, { sessionId: 'session-b' }];

    await expect(loadOwnerAgentStatusSnapshot(db as never, sessions)).resolves.toEqual([
      { configId: 'agent-a', status: 'ACTIVE' },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { sessionId: { in: ['session-a', 'session-b'] } },
      select: { configId: true, status: true },
    });
  });

  it('returns an empty snapshot and skips the global agent query when no owned sessions exist', async () => {
    const findMany = vi.fn();
    const db = { agent: { findMany } };

    await expect(loadOwnerAgentStatusSnapshot(db as never, [])).resolves.toEqual([]);
    await expect(loadOwnerAgentStatusSnapshot(null, [{ sessionId: 'session-a' }])).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });
});
