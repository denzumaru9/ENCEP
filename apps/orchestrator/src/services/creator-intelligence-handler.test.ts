import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PrismaClient } from '@prisma/client';
import { AuthError, type CreatorAuthService } from '../security/creator-auth-service.js';
import { createCreatorIntelligenceHandler } from './creator-intelligence-handler.js';
import type { CreatorIntelligenceService } from './creator-intelligence-service.js';

describe('creator intelligence HTTP boundary', () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (server?.listening) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    server = undefined;
  });

  async function start(auth: CreatorAuthService, service: CreatorIntelligenceService) {
    const handler = createCreatorIntelligenceHandler({} as PrismaClient, auth, service);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it('derives creator scope from the authenticated session, not a body-supplied creatorId', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = {
      createGoal: vi.fn().mockResolvedValue({ id: 'goal-1' }),
    } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/goals`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ creatorId: 'creator-attacker', title: 'Goal' }),
    });
    expect(response.status).toBe(201);
    expect(service.createGoal).toHaveBeenCalledWith('creator-authenticated', expect.objectContaining({ creatorId: 'creator-attacker' }));
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'creator_context', 'manage');
  });

  it('requires the read permission for context snapshots', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = { buildContext: vi.fn().mockResolvedValue({ creatorId: 'creator-a' }) } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/context`, { headers: { Authorization: 'Bearer test-token' } });
    expect(response.status).toBe(200);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'creator_context', 'read');
    expect(service.buildContext).toHaveBeenCalledWith('creator-a');
  });

  it('rejects unauthenticated requests before checking Creator permissions', async () => {
    const auth = {
      authenticate: vi.fn().mockRejectedValue(new AuthError('Unauthorized', 401)),
      requirePermission: vi.fn(),
    } as unknown as CreatorAuthService;
    const service = { getProfile: vi.fn() } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/profile`);
    expect(response.status).toBe(401);
    expect(auth.requirePermission).not.toHaveBeenCalled();
    expect(service.getProfile).not.toHaveBeenCalled();
  });

  it('rejects oversized JSON bodies before invoking Creator mutations', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = { createGoal: vi.fn() } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/goals`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'x'.repeat(17_000) }),
    });
    expect(response.status).toBe(413);
    expect(service.createGoal).not.toHaveBeenCalled();
  });

  it('rejects untrusted browser origins before authentication', async () => {
    const auth = { authenticate: vi.fn() } as unknown as CreatorAuthService;
    const service = {} as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/profile`, { headers: { Origin: 'https://untrusted.example' } });
    expect(response.status).toBe(403);
    expect(auth.authenticate).not.toHaveBeenCalled();
  });
});
