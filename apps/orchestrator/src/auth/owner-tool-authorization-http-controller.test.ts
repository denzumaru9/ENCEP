import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { OwnerToolAuthorizationHttpController } from './owner-tool-authorization-http-controller.js';

const origin = 'https://app.example.com';
const csrf = 'csrf-token-with-sufficient-entropy';

function responseRecorder() {
  let status = 0;
  let body = '';
  const response = {
    writeHead: vi.fn((code: number) => { status = code; }),
    setHeader: vi.fn(),
    end: vi.fn((value?: string) => { body = value ?? ''; }),
  };
  return {
    response: response as unknown as ServerResponse,
    status: () => status,
    body: () => body ? JSON.parse(body) as Record<string, unknown> : null,
  };
}

function request(method: string, url: string, headers: Record<string, string> = {}, body?: unknown) {
  return {
    method,
    url,
    headers,
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body));
    },
  } as unknown as IncomingMessage;
}

function ownerSession() {
  return {
    id: 'session-1',
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    stepUpAt: new Date(),
    ownerIdentity: {
      id: 'owner-1',
      providerUserId: '123456',
      providerLogin: 'encep-owner',
      status: 'active',
    },
  };
}

describe('OwnerToolAuthorizationHttpController', () => {
  it('rejects cross-origin requests before session lookup', async () => {
    const findUnique = vi.fn();
    const controller = new OwnerToolAuthorizationHttpController({
      ownerSession: { findUnique },
    } as unknown as PrismaClient, origin);
    const res = responseRecorder();

    await controller.handle(request('POST', '/auth/tools/grants', {
      origin: 'https://attacker.example',
    }), res.response);

    expect(res.status()).toBe(403);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('requires an owner session and CSRF token', async () => {
    const findUnique = vi.fn();
    const controller = new OwnerToolAuthorizationHttpController({
      ownerSession: { findUnique },
    } as unknown as PrismaClient, origin);
    const noSession = responseRecorder();
    await controller.handle(request('POST', '/auth/tools/grants', {
      origin,
    }, {}), noSession.response);
    expect(noSession.status()).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();

    const session = ownerSession();
    const csrfTokenHash = createHash('sha256').update(csrf, 'utf8').digest('hex');
    const prisma = {
      ownerSession: {
        findUnique: vi.fn().mockResolvedValue(session),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({ csrfTokenHash }),
      },
    };
    const protectedController = new OwnerToolAuthorizationHttpController(
      prisma as unknown as PrismaClient, origin,
    );
    const noCsrf = responseRecorder();
    await protectedController.handle(request('POST', '/auth/tools/grants', {
      origin,
      cookie: 'encep_owner_session=valid-token',
    }, {}), noCsrf.response);
    expect(noCsrf.status()).toBe(403);
  });

  it('creates a workspace grant only after active session step-up and records an audit', async () => {
    const session = ownerSession();
    const csrfTokenHash = createHash('sha256').update(csrf, 'utf8').digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const grant = {
      id: 'grant-1',
      projectId: 'workspace-1',
      capabilities: ['filesystem.read', 'git.read'],
      expiresAt,
      revokedAt: null,
    };
    const tx = {
      ownerSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ownerIdentity: { findUnique: vi.fn().mockResolvedValue({
        status: 'active', providerUserId: '123456',
      }) },
      project: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) },
      toolWorkspaceGrant: { upsert: vi.fn().mockResolvedValue(grant) },
      ownerAuthAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      ownerSession: {
        findUnique: vi.fn().mockResolvedValue(session),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({ csrfTokenHash }),
      },
      $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const controller = new OwnerToolAuthorizationHttpController(
      prisma as unknown as PrismaClient, origin,
    );
    const res = responseRecorder();

    await controller.handle(request('POST', '/auth/tools/grants', {
      origin,
      cookie: 'encep_owner_session=valid-token',
      'x-csrf-token': csrf,
    }, {
      workspaceId: 'workspace-1',
      capabilities: ['filesystem.read', 'git.read', 'filesystem.read'],
      expiresAt: expiresAt.toISOString(),
    }), res.response);

    expect(res.status()).toBe(201);
    expect(res.body()).toEqual({
      id: 'grant-1',
      workspaceId: 'workspace-1',
      capabilities: ['filesystem.read', 'git.read'],
      expiresAt: expiresAt.toISOString(),
      revokedAt: null,
    });
    expect(tx.ownerSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'session-1',
        ownerIdentityId: 'owner-1',
        stepUpAt: expect.objectContaining({ gt: expect.any(Date), lte: expect.any(Date) }),
      }),
    }));
    expect(tx.toolWorkspaceGrant.upsert).toHaveBeenCalled();
    expect(tx.ownerAuthAudit.create).toHaveBeenCalled();
  });

  it('fails closed when the owner session has no recent step-up', async () => {
    const session = ownerSession();
    const csrfTokenHash = createHash('sha256').update(csrf, 'utf8').digest('hex');
    const upsert = vi.fn();
    const tx = {
      ownerSession: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      ownerIdentity: { findUnique: vi.fn() },
      project: { findUnique: vi.fn() },
      toolWorkspaceGrant: { upsert },
      ownerAuthAudit: { create: vi.fn() },
    };
    const prisma = {
      ownerSession: {
        findUnique: vi.fn().mockResolvedValue(session),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({ csrfTokenHash }),
      },
      $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const controller = new OwnerToolAuthorizationHttpController(
      prisma as unknown as PrismaClient, origin,
    );
    const res = responseRecorder();

    await controller.handle(request('POST', '/auth/tools/grants', {
      origin,
      cookie: 'encep_owner_session=valid-token',
      'x-csrf-token': csrf,
    }, {
      workspaceId: 'workspace-1',
      capabilities: ['filesystem.read'],
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }), res.response);

    expect(res.status()).toBe(400);
    expect(upsert).not.toHaveBeenCalled();
  });
});
