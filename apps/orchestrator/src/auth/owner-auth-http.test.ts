import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOwnerAuthHandler } from './owner-auth-http.js';

const ENV_KEYS = [
  'ENCEP_AUTH_ORIGIN', 'ENCEP_WEBAUTHN_RP_ID', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'GITHUB_OWNER_ID', 'GITHUB_CALLBACK_URL',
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

});
