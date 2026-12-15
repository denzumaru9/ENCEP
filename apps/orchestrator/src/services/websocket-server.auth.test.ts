import { describe, expect, it } from 'vitest';
import { authenticateSocketCredentials } from './websocket-server.js';

describe('WebSocket owner-session authentication', () => {
  const ownerStore = {
    resolveSession: async (token: string) => token === 'valid-owner-session'
      ? { ownerIdentityId: 'owner-1', providerUserId: '12345', providerLogin: 'owner' }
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
