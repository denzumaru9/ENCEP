import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRealtimeSessionCommandHandlers,
  type RealtimeSessionCommands,
} from './realtime-session-command-handlers.js';

describe('createRealtimeSessionCommandHandlers', () => {
  let gateway: RealtimeSessionCommands;
  let emit: ReturnType<typeof vi.fn>;
  let onError: ReturnType<typeof vi.fn>;
  let handlers: ReturnType<typeof createRealtimeSessionCommandHandlers>;

  beforeEach(() => {
    gateway = {
      createSession: vi.fn().mockResolvedValue('session-1'),
      hasStoredSession: vi.fn().mockResolvedValue(true),
      stopSession: vi.fn().mockResolvedValue(undefined),
    };
    emit = vi.fn();
    onError = vi.fn();
    handlers = createRealtimeSessionCommandHandlers({
      getSessionGateway: () => gateway,
      emit,
      onError,
    });
  });

  it('creates a session with the default prompt when message is omitted', async () => {
    await handlers.create({ projectName: 'ENCEP' });
    expect(gateway.createSession).toHaveBeenCalledWith('ENCEP', 'Hello');
    expect(emit).toHaveBeenCalledWith('session:created', {
      sessionId: 'session-1',
      projectName: 'ENCEP',
    });
  });

  it('rejects invalid create payloads before calling the gateway', async () => {
    await handlers.create({ projectName: '' });
    expect(gateway.createSession).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('chat:error', {
      message: 'Project name must contain 1–120 characters',
    });
  });

  it('reports an unavailable gateway', async () => {
    handlers = createRealtimeSessionCommandHandlers({
      getSessionGateway: () => null,
      emit,
    });
    await handlers.create({ projectName: 'ENCEP' });
    expect(emit).toHaveBeenCalledWith('chat:error', { message: 'Session gateway not available' });
  });

  it('switches to an existing stored session', async () => {
    await handlers.switch({ sessionId: 'session-1' });
    expect(gateway.hasStoredSession).toHaveBeenCalledWith('session-1');
    expect(emit).toHaveBeenCalledWith('session:switched', { sessionId: 'session-1' });
  });

  it('reports a missing stored session', async () => {
    vi.mocked(gateway.hasStoredSession).mockResolvedValue(false);
    await handlers.switch({ sessionId: 'missing' });
    expect(emit).toHaveBeenCalledWith('chat:error', { message: 'Session missing not found' });
  });

  it('stops a session and acknowledges the command', async () => {
    await handlers.stop({ sessionId: 'session-1' });
    expect(gateway.stopSession).toHaveBeenCalledWith('session-1');
    expect(emit).toHaveBeenCalledWith('session:stopped', { sessionId: 'session-1' });
  });

  it('reports gateway errors without leaking the underlying error', async () => {
    vi.mocked(gateway.stopSession).mockRejectedValue(new Error('internal detail'));
    await handlers.stop({ sessionId: 'session-1' });
    expect(onError).toHaveBeenCalledWith('stopping session', expect.any(Error));
    expect(emit).toHaveBeenCalledWith('chat:error', {
      message: 'Failed to stop session session-1',
    });
  });
});
