import { describe, expect, it } from 'vitest';
import { authenticateSocketCredentials, isValidLegacyAccessToken } from './websocket-server.js';

describe('legacy WebSocket credential validation', () => {
  it('rejects connections when no legacy credential is configured', () => {
    expect(isValidLegacyAccessToken(undefined, 'anything')).toBe(false);
    expect(isValidLegacyAccessToken('', 'anything')).toBe(false);
  });

  it('rejects missing, non-string, and incorrect credentials', () => {
    expect(isValidLegacyAccessToken('configured-secret', undefined)).toBe(false);
    expect(isValidLegacyAccessToken('configured-secret', '')).toBe(false);
    expect(isValidLegacyAccessToken('configured-secret', 123)).toBe(false);
    expect(isValidLegacyAccessToken('configured-secret', 'incorrect-secret')).toBe(false);
  });

  it('accepts only an exact configured legacy credential', () => {
    expect(isValidLegacyAccessToken('configured-secret', 'configured-secret')).toBe(true);
  });
});


describe('WebSocket authentication decision', () => {
  const ownerStore = {
    resolveSession: async (token: string) => token === 'valid-owner-session'
      ? { ownerIdentityId: 'owner-1', providerUserId: '12345', providerLogin: 'owner' }
      : null,
  };

  it('rejects anonymous connections when owner auth and legacy auth are absent', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: null,
      configuredLegacyToken: undefined,
      suppliedLegacyToken: undefined,
      ownerIdentityStore: null,
    })).rejects.toThrow('Authentication required');
  });

  it('resolves a valid owner cookie into a server-created owner principal', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: 'valid-owner-session',
      configuredLegacyToken: undefined,
      suppliedLegacyToken: undefined,
      ownerIdentityStore: ownerStore as never,
    })).resolves.toEqual({
      actorId: 'owner-1',
      actorKind: 'project_owner',
      providerUserId: '12345',
    });
  });

  it('rejects invalid owner cookies without falling back to a valid legacy token', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: 'invalid-owner-session',
      configuredLegacyToken: 'legacy-secret',
      suppliedLegacyToken: 'legacy-secret',
      ownerIdentityStore: ownerStore as never,
    })).rejects.toThrow('Owner session is invalid or expired');
  });

  it('allows a valid legacy credential without creating an owner principal', async () => {
    await expect(authenticateSocketCredentials({
      ownerToken: null,
      configuredLegacyToken: 'legacy-secret',
      suppliedLegacyToken: 'legacy-secret',
      ownerIdentityStore: null,
    })).resolves.toBeNull();
  });
});
