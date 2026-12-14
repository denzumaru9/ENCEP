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

function request(method: string, url: string) {
  return { method, url, headers: {} } as unknown as IncomingMessage;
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
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toContain('HttpOnly; Secure; SameSite=Lax');
    expect(cookies[1]).toContain('Secure; SameSite=Lax');
    expect(cookies[1]).not.toContain('HttpOnly');
  });

  it('rejects OAuth state replay before making any provider request', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const fetcher = vi.fn();
    const controller = new OwnerGithubOAuthController({
      ownerAuthChallenge: { updateMany },
    } as unknown as PrismaClient, config, () => new Date(), fetcher);
    const res = responseRecorder();

    await controller.handle(request(
      'GET', '/auth/github/callback?code=provider-code&state=' + 'B'.repeat(43),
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
    const controller = new OwnerGithubOAuthController({
      ownerAuthChallenge: { updateMany },
      ownerSession: { create: ownerSessionCreate },
    } as unknown as PrismaClient, config, () => new Date(), fetcher);
    const res = responseRecorder();

    await controller.handle(request(
      'GET', '/auth/github/callback?code=provider-code&state=' + 'C'.repeat(43),
    ), res.response);

    expect(res.status()).toBe(400);
    expect(ownerSessionCreate).not.toHaveBeenCalled();
  });
});
