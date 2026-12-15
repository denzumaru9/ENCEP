import { describe, expect, it } from 'vitest';
import {
  authenticateSocketCredentials,
  filterAgentEventsForOwner,
  isTrustedOwnerSocketOrigin,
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
