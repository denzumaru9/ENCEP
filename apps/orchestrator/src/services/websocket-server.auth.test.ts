import { describe, expect, it } from 'vitest';
import { isValidLegacyAccessToken } from './websocket-server.js';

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
