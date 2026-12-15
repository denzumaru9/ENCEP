import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  OwnerGithubOAuthController,
  type OwnerGithubOAuthConfig,
} from './owner-github-oauth-controller.js';

const config: OwnerGithubOAuthConfig = {
  clientId: 'github-client-id',
  clientSecret: 'github-client-secret-value',
  expectedOwnerGithubId: '123456',
  callbackUrl: 'https://app.example.com/auth/github/callback',
  webOrigin: 'https://app.example.com',
  pkceSecret: 'a-server-only-pkce-secret-with-at-least-32-characters',
};

function responseRecorder() {
  let status = 0;
  let headers: Record<string, unknown> = {};
  let body = '';
  const response = {
    writeHead: vi.fn((code: number, values?: Record<string, unknown>) => {
      status = code;
      headers = values ?? {};
    }),
    setHeader: vi.fn(),
    end: vi.fn((value?: string) => { body = value ?? ''; }),
  };
  return {
    response: response as unknown as ServerResponse,
    status: () => status,
    headers: () => headers,
    body: () => body,
  };
}

function request(method: string, url: string, headers: Record<string, string> = {}) {
  return { method, url, headers } as unknown as IncomingMessage;
}

describe('OwnerGithubOAuthController', () => {
  it('requires HTTPS callback and web origins with a fixed callback path', () => {
    expect(() => new OwnerGithubOAuthController({} as PrismaClient, {
      ...config, callbackUrl: 'http://app.example.com/auth/github/callback',
    })).toThrow(/HTTPS/);
    expect(() => new OwnerGithubOAuthController({} as PrismaClient, {
      ...config, callbackUrl: 'https://app.example.com/callback',
    })).toThrow(/callback URL/);
    expect(() => new OwnerGithubOAuthController({} as PrismaClient, {
      ...config, webOrigin: 'https://other.example.com',
    })).toThrow(/share an HTTPS origin/);
  });

  it('creates one-time state and S256 PKCE before redirecting to GitHub', async () => {
    const create = vi.fn().mockResolvedValue({});
    const controller = new OwnerGithubOAuthController({
      ownerAuthChallenge: { create },
    } as unknown as PrismaClient, config, () => new Date('2026-12-14T12:00:00Z'));
    const res = responseRecorder();

    await controller.handle(request('GET', '/auth/github/start'), res.response);

    expect(res.status()).toBe(302);
    const location = new URL(String(res.headers().Location));
    expect(location.origin).toBe('https://github.com');
    expect(location.pathname).toBe('/login/oauth/authorize');
    expect(location.searchParams.get('client_id')).toBe(config.clientId);
    expect(location.searchParams.get('redirect_uri')).toBe(config.callbackUrl);
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const state = location.searchParams.get('state')!;
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((res.headers()['Set-Cookie'] as string[])[0]).toContain('HttpOnly; Secure; SameSite=Lax; Max-Age=600');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        challengeHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        purpose: 'oauth',
        expiresAt: new Date('2026-12-14T12:10:00Z'),
      }),
    });
  });

  it('exchanges a one-time state with PKCE, verifies the configured GitHub owner, and issues secure cookies', async () => {
    const state = 'A'.repeat(43);
    const owner = {
      id: 'owner-1',
      provider: 'github',
      providerUserId: config.expectedOwnerGithubId,
      providerLogin: 'encep-owner',
      status: 'active',
    };
    const ownerIdentity = {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue(owner),
    };
    const tx = {
      ownerIdentity,
      ownerAuthAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      ownerAuthChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ownerIdentity: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
      ownerSession: { create: vi.fn().mockResolvedValue({}) },
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        access_token: 'short-lived-provider-token',
        token_type: 'bearer',
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: Number(config.expectedOwnerGithubId),
        login: 'encep-owner',
      }), { status: 200 }));
    const controller = new OwnerGithubOAuthController(
      prisma as unknown as PrismaClient,
      config,
      () => new Date('2026-12-14T12:00:00Z'),
      fetcher,
    );
    const res = responseRecorder();

    await controller.handle(request(
      'GET', '/auth/github/callback?code=provider-code&state=' + state,
      { cookie: 'encep_oauth_state=' + state },
    ), res.response);

    expect(prisma.ownerAuthChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        purpose: 'oauth',
        ownerIdentityId: null,
        consumedAt: null,
      }),
    }));
    const exchangeBody = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as Record<string, string>;
    expect(exchangeBody.code_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(exchangeBody.client_secret).toBe(config.clientSecret);
    expect(prisma.ownerSession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ownerIdentityId: 'owner-1',
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        csrfTokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        expiresAt: new Date('2026-12-15T00:00:00Z'),
      }),
    });
    expect(res.status()).toBe(302);
    expect(res.headers().Location).toBe(config.webOrigin + '/');
    const cookies = res.headers()['Set-Cookie'] as string[];
    expect(cookies).toHaveLength(3);
    expect(cookies[0]).toContain('HttpOnly; Secure; SameSite=Lax');
    expect(cookies[1]).toContain('Secure; SameSite=Lax');
    expect(cookies[1]).not.toContain('HttpOnly');
    expect(cookies[2]).toContain('encep_oauth_state=;');
  });


  it('returns only minimal owner session status for the matching browser origin', async () => {
    const session = {
      id: 'session-1',
      revokedAt: null,
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      stepUpAt: new Date('2026-12-14T11:59:00Z'),
      ownerIdentity: {
        id: 'owner-1', providerUserId: '123456',
        providerLogin: 'encep-owner', status: 'active',
      },
    };
    const prisma = {
      ownerSession: {
        findUnique: vi.fn().mockResolvedValue(session),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const controller = new OwnerGithubOAuthController(
      prisma as unknown as PrismaClient, config,
    );
    const res = responseRecorder();

    await controller.handle(request('GET', '/auth/session', {
      origin: config.webOrigin,
      cookie: 'encep_owner_session=valid-session-token',
    }), res.response);

    expect(res.status()).toBe(200);
    expect(JSON.parse(res.body())).toEqual({
      authenticated: true,
      ownerLogin: 'encep-owner',
      stepUpAt: '2026-12-14T11:59:00.000Z',
    });
  });

  it('returns unauthenticated without exposing session details when no cookie exists', async () => {
    const findUnique = vi.fn();
    const controller = new OwnerGithubOAuthController({
      ownerSession: { findUnique },
    } as unknown as PrismaClient, config);
    const res = responseRecorder();

    await controller.handle(request('GET', '/auth/session', {
      origin: config.webOrigin,
    }), res.response);

    expect(res.status()).toBe(200);
    expect(JSON.parse(res.body())).toEqual({ authenticated: false });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects cross-origin session status checks', async () => {
    const findUnique = vi.fn();
    const controller = new OwnerGithubOAuthController({
      ownerSession: { findUnique },
    } as unknown as PrismaClient, config);
    const res = responseRecorder();

    await controller.handle(request('GET', '/auth/session', {
      origin: 'https://attacker.example',
    }), res.response);

    expect(res.status()).toBe(403);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('revokes an owner session only after same-origin CSRF validation and clears both cookies', async () => {
    const { createHash } = await import('node:crypto');
    const token = 'owner-session-token';
    const csrf = 'csrf-token-with-sufficient-entropy';
    const csrfTokenHash = createHash('sha256').update(csrf, 'utf8').digest('hex');
    const session = {
      id: 'session-1',
      tokenHash: 'stored-token-hash',
      revokedAt: null,
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      stepUpAt: null,
      ownerIdentity: {
        id: 'owner-1', providerUserId: '123456',
        providerLogin: 'encep-owner', status: 'active',
      },
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      ownerSession: {
        findUnique: vi.fn().mockResolvedValue(session),
        findFirst: vi.fn().mockResolvedValue({ csrfTokenHash }),
        updateMany,
      },
    };
    const controller = new OwnerGithubOAuthController(
      prisma as unknown as PrismaClient, config,
    );
    const res = responseRecorder();

    await controller.handle({
      method: 'POST',
      url: '/auth/logout',
      headers: {
        origin: config.webOrigin,
        cookie: 'encep_owner_session=' + token,
        'x-csrf-token': csrf,
      },
    } as unknown as IncomingMessage, res.response);

    expect(res.status()).toBe(204);
    expect(updateMany).toHaveBeenCalledTimes(2);
    const cookies = res.headers()['Set-Cookie'] as string[];
    expect(cookies).toHaveLength(2);
    expect(cookies.every(cookie => cookie.includes('Max-Age=0'))).toBe(true);
  });

  it('does not revoke an owner session when logout CSRF validation fails', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      ownerSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'session-1', revokedAt: null,
          expiresAt: new Date('2027-01-01T00:00:00Z'),
          ownerIdentity: {
            id: 'owner-1', providerUserId: '123456',
            providerLogin: 'encep-owner', status: 'active',
          },
        }),
        findFirst: vi.fn().mockResolvedValue(null),
        updateMany,
      },
    };
    const controller = new OwnerGithubOAuthController(
      prisma as unknown as PrismaClient, config,
    );
    const res = responseRecorder();

    await controller.handle({
      method: 'POST',
      url: '/auth/logout',
      headers: {
        origin: config.webOrigin,
        cookie: 'encep_owner_session=owner-session-token',
        'x-csrf-token': 'csrf-token-with-sufficient-entropy',
      },
    } as unknown as IncomingMessage, res.response);

    expect(res.status()).toBe(403);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it('rejects OAuth callbacks not bound to the initiating browser cookie', async () => {
    const updateMany = vi.fn();
    const fetcher = vi.fn();
    const controller = new OwnerGithubOAuthController({
      ownerAuthChallenge: { updateMany },
    } as unknown as PrismaClient, config, () => new Date(), fetcher);
    const res = responseRecorder();
    const state = 'D'.repeat(43);

    await controller.handle(request(
      'GET', '/auth/github/callback?code=provider-code&state=' + state,
    ), res.response);

    expect(res.status()).toBe(400);
    expect(updateMany).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    expect((res.headers()['Set-Cookie'] as string[])[0]).toContain('Max-Age=0');
  });

  it('rejects OAuth state replay before making any provider request', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const fetcher = vi.fn();
    const controller = new OwnerGithubOAuthController({
      ownerAuthChallenge: { updateMany },
    } as unknown as PrismaClient, config, () => new Date(), fetcher);
    const res = responseRecorder();

    const state = 'B'.repeat(43);
    await controller.handle(request(
      'GET', '/auth/github/callback?code=provider-code&state=' + state,
      { cookie: 'encep_oauth_state=' + state },
    ), res.response);

    expect(res.status()).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not issue a session to a GitHub account outside the owner allowlist', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        access_token: 'short-lived-provider-token', token_type: 'bearer',
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: 654321, login: 'not-owner',
      }), { status: 200 }));
    const ownerSessionCreate = vi.fn();
    const auditCreate = vi.fn().mockResolvedValue({});
    const controller = new OwnerGithubOAuthController({
      ownerAuthChallenge: { updateMany },
      ownerAuthAudit: { create: auditCreate },
      ownerSession: { create: ownerSessionCreate },
    } as unknown as PrismaClient, config, () => new Date(), fetcher);
    const res = responseRecorder();

    const state = 'C'.repeat(43);
    await controller.handle(request(
      'GET', '/auth/github/callback?code=provider-code&state=' + state,
      { cookie: 'encep_oauth_state=' + state },
    ), res.response);

    expect(res.status()).toBe(400);
    expect(ownerSessionCreate).not.toHaveBeenCalled();
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ outcome: 'rejected' }) }));
  });
});
