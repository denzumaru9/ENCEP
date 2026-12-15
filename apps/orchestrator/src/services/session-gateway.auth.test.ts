import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionGateway } from './session-gateway.js';

function createHarness(ownerIdentityId = 'owner-a') {
  const handle = { sessionId: 'session-1', configId: 'cea', send: vi.fn(), close: vi.fn().mockResolvedValue(undefined) };
  const adapter = { createSession: vi.fn().mockResolvedValue(handle), listSessions: vi.fn(), stop: vi.fn(), stopAll: vi.fn() };
  const eventBus = { publish: vi.fn(), publishStatus: vi.fn() };
  const db = {
    session: {
      create: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn().mockResolvedValue({ sessionId: 'session-1', ownerIdentityId, projectName: 'Project', status: 'IDLE' }),
      findFirst: vi.fn().mockResolvedValue({ sessionId: 'session-1' }),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    agent: { update: vi.fn() },
  };
  const gateway = new SessionGateway(adapter as never, eventBus as never, db as never, 60_000);
  return { gateway, adapter, eventBus, db, handle };
}

describe('SessionGateway Creator ownership', () => {
  it('persists the authenticated owner when creating a workspace session', async () => {
    const h = createHarness();
    await expect(h.gateway.createSession('owner-a', 'Project', 'Hello')).resolves.toBe('session-1');
    expect(h.db.session.create).toHaveBeenCalledWith({
      data: { ownerIdentityId: 'owner-a', projectName: 'Project', sessionId: 'session-1', status: 'ACTIVE' },
    });
    await h.gateway.stopSession('owner-a', 'session-1');
  });

  it('rejects sending messages to another Creator\'s session before invoking the adapter', async () => {
    const h = createHarness('owner-a');
    await expect(h.gateway.sendMessage('owner-b', 'session-1', 'Hello')).rejects.toThrow(
      'Session is not owned by the authenticated Creator',
    );
    expect(h.adapter.createSession).not.toHaveBeenCalled();
  });

  it('scopes session listing and lookup to the authenticated owner', async () => {
    const h = createHarness();
    await h.gateway.listSessions('owner-b');
    expect(h.db.session.findMany).toHaveBeenCalledWith({
      where: { ownerIdentityId: 'owner-b', status: { not: 'STOPPED' } },
      orderBy: { lastActive: 'desc' },
    });
    await h.gateway.hasStoredSession('owner-b', 'session-1');
    expect(h.db.session.findFirst).toHaveBeenCalledWith({
      where: { sessionId: 'session-1', ownerIdentityId: 'owner-b' },
      select: { status: true },
    });
  });

  it('rejects stopping a session not owned by the authenticated Creator', async () => {
    const h = createHarness();
    h.db.session.findFirst.mockResolvedValueOnce(null);
    await expect(h.gateway.stopSession('owner-b', 'session-1')).rejects.toThrow(
      'Session is not owned by the authenticated Creator',
    );
    expect(h.db.session.updateMany).not.toHaveBeenCalled();
  });
});
