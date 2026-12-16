import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: vi.fn(async () => ({ challenge: 'step-up-challenge-value-123456' })),
  generateRegistrationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(async () => ({
    verified: true, authenticationInfo: { newCounter: 7 },
  })),
  verifyRegistrationResponse: vi.fn(),
}));
import { createOwnerAuthHandler } from './owner-auth-http.js';
import { ownerStepUpContextHash } from './owner-identity-store.js';

const ENV_KEYS = [
  'ENCEP_AUTH_ORIGIN', 'ENCEP_WEBAUTHN_RP_ID', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'GITHUB_OWNER_ID', 'GITHUB_CALLBACK_URL',
  'ENCEP_ANDROID_PASSKEY_ORIGINS',
] as const;
const previousEnv = new Map<string, string | undefined>();

async function withServer(handler: ReturnType<typeof createOwnerAuthHandler>, run: (baseUrl: string) => Promise<void>) {
  const server: Server = createServer(async (req, res) => {
    if (await handler(req, res)) return;
    res.writeHead(404); res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port');
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

function configureAuthEnv() {
  process.env.ENCEP_AUTH_ORIGIN = 'https://encep.example.test';
  process.env.ENCEP_WEBAUTHN_RP_ID = 'example.test';
  process.env.GITHUB_CLIENT_ID = 'test-client-id';
  process.env.GITHUB_CLIENT_SECRET = 'test-client-secret';
  process.env.GITHUB_OWNER_ID = '123456';
  process.env.GITHUB_CALLBACK_URL = 'https://encep.example.test/auth/github/callback';
}

describe('owner authentication HTTP boundary', () => {
  beforeEach(() => {
    previousEnv.clear();
    for (const key of ENV_KEYS) previousEnv.set(key, process.env[key]);
    configureAuthEnv();
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = previousEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('fails closed for native Android Passkey when no signing-certificate origin is allowlisted', async () => {
    const handler = createOwnerAuthHandler({} as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/native/passkey/auth/options');
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        error: 'Native Android Passkey origins are not configured',
      });
    });
  });

  it('requires a valid native session and CSRF token before issuing registration options', async () => {
    process.env.ENCEP_ANDROID_PASSKEY_ORIGINS =
      'android:apk-key-hash:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const generate = vi.mocked((await import('@simplewebauthn/server')).generateRegistrationOptions);
    const handler = createOwnerAuthHandler({
      resolveSession: async () => ({
        sessionId: 'native-session-1', ownerIdentityId: 'owner-1',
        providerUserId: '123456', providerLogin: 'owner',
      }),
      verifyCsrfToken: async () => false,
    } as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/native/passkey/register/options', {
        headers: { Authorization: 'Bearer ' + 'a'.repeat(43), 'X-ENCEP-CSRF': 'invalid' },
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: 'Native session CSRF validation failed' });
      expect(generate).not.toHaveBeenCalled();
    });
  });

  it('fails closed when trusted HTTPS authentication configuration is incomplete', async () => {
    delete process.env.GITHUB_CLIENT_SECRET;
    const handler = createOwnerAuthHandler({} as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/github/start');
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining('trusted HTTPS origin') });
    });
  });

  it('rejects an RP ID or callback that does not belong to the configured origin', async () => {
    process.env.ENCEP_WEBAUTHN_RP_ID = 'unrelated.example';
    const handler = createOwnerAuthHandler({} as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/github/start');
      expect(response.status).toBe(503);
    });
  });

  it('creates a one-time OAuth state and PKCE S256 authorization redirect', async () => {
    const challenges: Array<{ challenge: string; purpose: string; expiresAt: Date }> = [];
    const store = {
      createChallenge: async (input: { challenge: string; purpose: string; expiresAt: Date }) => { challenges.push(input); },
    };
    const handler = createOwnerAuthHandler(store as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/github/start', { redirect: 'manual' });
      expect(response.status).toBe(302);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.origin).toBe('https://github.com');
      expect(location.pathname).toBe('/login/oauth/authorize');
      expect(location.searchParams.get('client_id')).toBe('test-client-id');
      expect(location.searchParams.get('state')).toBeTruthy();
      expect(location.searchParams.get('code_challenge_method')).toBe('S256');
      expect(location.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(challenges).toHaveLength(1);
      expect(challenges[0].purpose).toBe('oauth');
      expect(challenges[0].challenge).toBe(location.searchParams.get('state'));
      expect(challenges[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
      expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    });
  });

  it('starts native GitHub OAuth with a one-time state and app PKCE binding', async () => {
    const appChallenge = 'A'.repeat(43);
    const challenges: Array<{ challenge: string; purpose: string }> = [];
    const store = {
      createChallenge: async (input: { challenge: string; purpose: string }) => { challenges.push(input); },
    };
    const handler = createOwnerAuthHandler(store as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/native/github/start?code_challenge=' + appChallenge, { redirect: 'manual' });
      expect(response.status).toBe(302);
      const location = new URL(response.headers.get('location') ?? '');
      const state = location.searchParams.get('state') ?? '';
      const payload = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as {
        version: number; nonce: string; codeChallenge: string;
      };
      expect(location.origin).toBe('https://github.com');
      expect(payload).toMatchObject({ version: 1, codeChallenge: appChallenge });
      expect(payload.nonce).toBeTruthy();
      expect(challenges).toHaveLength(1);
      expect(challenges[0]).toMatchObject({ challenge: state, purpose: 'oauth' });
      expect(response.headers.get('set-cookie')).toContain('encep_oauth_state=');
      expect(response.headers.get('set-cookie')).toContain('encep_oauth_verifier=');
    });
  });

  it('exchanges a native PKCE handoff for a revocable owner session', async () => {
    const verifier = 'b'.repeat(43);
    const expectedChallenge = createHash('sha256').update(verifier).digest('base64url');
    const createSession = vi.fn();
    const store = {
      consumeNativeHandoff: vi.fn(async (code: string, challenge: string) =>
        code === 'c'.repeat(43) && challenge === expectedChallenge ? 'owner-1' : null),
      getOwner: async () => ({ id: 'owner-1', providerUserId: '123456', providerLogin: 'owner', status: 'active' }),
      createSession,
      recordAuthAudit: vi.fn(),
    };
    const handler = createOwnerAuthHandler(store as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/native/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'c'.repeat(43), codeVerifier: verifier }),
      });
      expect(response.status).toBe(200);
      const body = await response.json() as Record<string, unknown>;
      expect(body).toMatchObject({
        accessToken: expect.any(String),
        csrfToken: expect.any(String),
        owner: { providerUserId: '123456', providerLogin: 'owner' },
      });
      expect(createSession).toHaveBeenCalledWith(expect.objectContaining({
        ownerIdentityId: 'owner-1',
        token: body.accessToken,
        csrfToken: body.csrfToken,
      }));
      expect(response.headers.get('cache-control')).toBe('no-store');
    });
  });

  it('revokes the native owner session and notifies the WebSocket session revoker', async () => {
    const revokeSession = vi.fn(async () => true);
    const onSessionRevoked = vi.fn();
    const store = {
      verifyCsrfToken: vi.fn(async (token: string, csrf: string) =>
        token === 'native-session-token-1234567890123456' && csrf === 'csrf-valid'),
      resolveSession: vi.fn(async () => ({
        sessionId: 'db-session-42', ownerIdentityId: 'owner-1',
        providerUserId: '123456', providerLogin: 'owner',
      })),
      revokeSession,
      recordAuthAudit: vi.fn(),
    };
    const handler = createOwnerAuthHandler(store as never, onSessionRevoked);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/native/logout', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer native-session-token-1234567890123456',
          'X-ENCEP-CSRF': 'csrf-valid',
        },
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ authenticated: false });
      expect(revokeSession).toHaveBeenCalledWith('native-session-token-1234567890123456');
      expect(onSessionRevoked).toHaveBeenCalledOnce();
      expect(onSessionRevoked).toHaveBeenCalledWith('db-session-42');
      expect(store.recordAuthAudit).toHaveBeenCalledWith(expect.objectContaining({
        action: 'native_session_logout', outcome: 'success',
      }));
    });
  });

  it('rejects state-changing requests from an untrusted browser origin', async () => {
    const handler = createOwnerAuthHandler({} as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/logout', {
        method: 'POST', headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' }, body: '{}',
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: 'Origin rejected' });
    });
  });
  it('allows same-origin GET fetches without Origin when Fetch Metadata confirms same-origin', async () => {
    const handler = createOwnerAuthHandler({ resolveSession: async () => null } as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/me', {
        headers: { 'Sec-Fetch-Site': 'same-origin' },
      });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ authenticated: false });
    });
  });

  it('rejects originless auth reads without same-origin Fetch Metadata', async () => {
    const handler = createOwnerAuthHandler({} as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/me');
      expect(response.status).toBe(403);
    });
  });


  it('issues an owner-bound step-up challenge only for a valid owner session and CSRF cookie', async () => {
    const challenges: Array<{ ownerIdentityId: string; challenge: string; purpose: string; contextHash: string; sessionId: string; expiresAt: Date; now: Date }> = [];
    const store = {
      resolveSession: async () => ({ sessionId: 'session-valid', ownerIdentityId: 'owner-1', providerUserId: '123456', providerLogin: 'owner' }),
      verifyCsrfToken: async (_token: string, csrf: string) => csrf === 'csrf-valid',
      getPasskeys: async () => [{ credentialId: 'credential-1', transports: ['internal'] }],
      createChallenge: async (input: typeof challenges[number]) => { challenges.push(input); },
    };
    const handler = createOwnerAuthHandler(store as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/passkey/step-up/options?workItemId=work-1&revision=4&commitSha=' + 'a'.repeat(40), {
        headers: {
          Origin: 'https://encep.example.test',
          Cookie: 'encep_owner_session=session-valid; encep_csrf=csrf-valid',
        },
      });
      expect(response.status).toBe(200);
      expect(challenges).toHaveLength(1);
      const context = { workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40) };
      expect(challenges[0]).toMatchObject({
        ownerIdentityId: 'owner-1',
        challenge: 'step-up-challenge-value-123456',
        purpose: 'step_up',
        contextHash: ownerStepUpContextHash(context),
        sessionId: 'session-valid',
      });
      expect(challenges[0].expiresAt.getTime() - challenges[0].now.getTime()).toBeGreaterThanOrEqual(5 * 60 * 1000 - 1_000);
      expect(challenges[0].expiresAt.getTime() - challenges[0].now.getTime()).toBeLessThanOrEqual(5 * 60 * 1000);
      expect(response.headers.get('cache-control')).toBe('no-store');
    });
  });

  it('requires a same-owner passkey and consumes a one-time step-up challenge before marking the session', async () => {
    const calls: string[] = [];
    const store = {
      resolveSession: async () => ({ sessionId: 'session-valid', ownerIdentityId: 'owner-1', providerUserId: '123456', providerLogin: 'owner' }),
      verifyCsrfToken: async (_token: string, csrf: string) => csrf === 'csrf-valid',
      getPasskeyByCredentialId: async (id: string) => id === 'credential-1' ? ({
        ownerIdentityId: 'owner-1', credentialId: id, signCount: 6n,
        publicKey: new Uint8Array([1, 2, 3]), transports: ['internal'],
      }) : null,
      getOwner: async () => ({ id: 'owner-1', status: 'active' }),
      consumeChallenge: async (challenge: string, purpose: string, _now: Date, ownerId: string, contextHash: string, sessionId: string) => {
        calls.push('consume');
        return challenge === 'step-up-challenge-value-123456' && purpose === 'step_up' &&
          ownerId === 'owner-1' && sessionId === 'session-valid' && contextHash === ownerStepUpContextHash({
            workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40),
          });
      },
      updatePasskeyCounter: async (_id: string, counter: number) => { calls.push('counter:' + counter); },
      markSessionStepUp: async (token: string, contextHash: string) => {
        calls.push('step-up:' + token);
        return token === 'session-valid' && contextHash === ownerStepUpContextHash({
          workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40),
        });
      },
      recordAuthAudit: async () => { calls.push('audit'); },
    };
    const handler = createOwnerAuthHandler(store as never);
    const clientDataJSON = Buffer.from(JSON.stringify({
      type: 'webauthn.get', challenge: 'step-up-challenge-value-123456',
      origin: 'https://encep.example.test',
    })).toString('base64url');
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/passkey/step-up/verify', {
        method: 'POST',
        headers: {
          Origin: 'https://encep.example.test',
          'Content-Type': 'application/json',
          'X-ENCEP-CSRF': 'csrf-valid',
          Cookie: 'encep_owner_session=session-valid; encep_csrf=csrf-valid',
        },
        body: JSON.stringify({ id: 'credential-1', response: { clientDataJSON }, workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40) }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ verified: true });
      expect(calls).toEqual(['consume', 'counter:7', 'step-up:session-valid', 'audit']);
    });
  });

  it('rejects a passkey belonging to another owner during step-up', async () => {
    const store = {
      resolveSession: async () => ({ ownerIdentityId: 'owner-1', providerUserId: '123456', providerLogin: 'owner' }),
      verifyCsrfToken: async () => true,
      getPasskeyByCredentialId: async () => ({
        ownerIdentityId: 'owner-2', credentialId: 'credential-foreign', signCount: 0n,
        publicKey: new Uint8Array([1]), transports: [],
      }),
    };
    const handler = createOwnerAuthHandler(store as never);
    const clientDataJSON = Buffer.from(JSON.stringify({
      challenge: 'step-up-challenge-value-123456',
    })).toString('base64url');
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/passkey/step-up/verify', {
        method: 'POST',
        headers: {
          Origin: 'https://encep.example.test', 'Content-Type': 'application/json',
          'X-ENCEP-CSRF': 'csrf-valid',
          Cookie: 'encep_owner_session=session-valid; encep_csrf=csrf-valid',
        },
        body: JSON.stringify({ id: 'credential-foreign', response: { clientDataJSON }, workItemId: 'work-1', revision: 4, commitSha: 'a'.repeat(40) }),
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: 'Passkey does not belong to the authenticated owner',
      });
    });
  });


  it('revokes the current session on CSRF-protected logout and rejects the same cookie afterward', async () => {
    let revoked = false;
    const store = {
      verifyCsrfToken: async (token: string, csrf: string) =>
        token === 'session-valid' && csrf === 'csrf-valid',
      resolveSession: async (token: string) => !revoked && token === 'session-valid'
        ? { sessionId: 'session-1', ownerIdentityId: 'owner-1', providerUserId: '123456', providerLogin: 'owner' }
        : null,
      revokeSession: async (token: string) => {
        if (token !== 'session-valid' || revoked) return false;
        revoked = true;
        return true;
      },
      recordAuthAudit: vi.fn(),
    };
    const onSessionRevoked = vi.fn();
    const handler = createOwnerAuthHandler(store as never, onSessionRevoked);
    await withServer(handler, async (baseUrl) => {
      const headers = {
        Origin: 'https://encep.example.test',
        'X-ENCEP-CSRF': 'csrf-valid',
        Cookie: 'encep_owner_session=session-valid; encep_csrf=csrf-valid',
      };
      const logout = await fetch(baseUrl + '/auth/logout', { method: 'POST', headers });
      expect(logout.status).toBe(200);
      expect(await logout.json()).toMatchObject({ authenticated: false });
      expect(revoked).toBe(true);
      expect(onSessionRevoked).toHaveBeenCalledWith('session-1');
      expect(store.recordAuthAudit).toHaveBeenCalledWith(expect.objectContaining({
        ownerIdentityId: 'owner-1', action: 'session_logout', outcome: 'success',
      }));
      const setCookie = logout.headers.getSetCookie().join('; ');
      expect(setCookie).toContain('encep_owner_session=');
      expect(setCookie).toContain('encep_csrf=');
      expect(setCookie.match(/Max-Age=0/g)).toHaveLength(2);

      const staleSession = await fetch(baseUrl + '/auth/me', {
        headers: { ...headers, 'Sec-Fetch-Site': 'same-origin' },
      });
      expect(staleSession.status).toBe(401);
      expect(await staleSession.json()).toMatchObject({ authenticated: false });
    });
  });

  it('rejects logout when the CSRF header does not match the session cookie', async () => {
    const revokeSession = vi.fn();
    const handler = createOwnerAuthHandler({
      verifyCsrfToken: async () => true,
      resolveSession: async () => ({ sessionId: 'session-1', ownerIdentityId: 'owner-1', providerUserId: '123456', providerLogin: 'owner' }),
      revokeSession,
    } as never);
    await withServer(handler, async (baseUrl) => {
      const response = await fetch(baseUrl + '/auth/logout', {
        method: 'POST',
        headers: {
          Origin: 'https://encep.example.test',
          'X-ENCEP-CSRF': 'wrong-csrf',
          Cookie: 'encep_owner_session=session-valid; encep_csrf=csrf-valid',
        },
      });
      expect(response.status).toBe(403);
      expect(revokeSession).not.toHaveBeenCalled();
    });
  });

});
