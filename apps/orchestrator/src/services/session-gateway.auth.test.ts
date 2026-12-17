import { describe, expect, it, vi } from 'vitest';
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

  it('stamps adapter events with the authenticated Creator owner before publishing', async () => {
    const h = createHarness('owner-a');
    await h.gateway.createSession('owner-a', 'Project', 'Hello');
    const onEvent = h.adapter.createSession.mock.calls[0]?.[2] as (event: {
      id: string; agentId: string; runId: string; seq: number; stream: 'assistant'; timestamp: number;
      data: { text: string };
    }) => Promise<void>;
    await onEvent({
      id: 'event-1', agentId: 'agent-1', runId: 'run-1', seq: 1,
      stream: 'assistant', timestamp: 1, data: { text: 'private output' },
    });
    expect(h.eventBus.publish).toHaveBeenCalledWith(expect.objectContaining({
      id: 'event-1',
      ownerIdentityId: 'owner-a',
    }));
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
