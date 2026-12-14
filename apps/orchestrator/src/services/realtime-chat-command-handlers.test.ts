import { describe, expect, it, vi } from 'vitest';
import { createRealtimeChatCommandHandler, type RealtimeChatCommands } from './realtime-chat-command-handlers.js';

function setup(gateway: RealtimeChatCommands | null = null) {
  const events: Array<{ channel: string; payload: unknown }> = [];
  const sendMessage = vi.fn(async () => undefined);
  const createSession = vi.fn(async () => 'session-new');
  const handler = createRealtimeChatCommandHandler({
    getSessionGateway: () => gateway ? { ...gateway, sendMessage, createSession } : null,
    broadcast: (channel, payload) => events.push({ channel: `broadcast:${channel}`, payload }),
    emit: (channel, payload) => events.push({ channel, payload }),
  });
  return { handler, events, sendMessage, createSession };
}

describe('realtime chat command handler', () => {
  it('rejects invalid payloads without broadcasting or routing', async () => {
    const { handler, events, sendMessage, createSession } = setup({
      sendMessage: async () => undefined,
      createSession: async () => 'unused',
    });
    await handler.handle({ content: '   ' });
    expect(events).toEqual([{ channel: 'chat:error', payload: { message: 'Message must contain 1–10000 characters' } }]);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
  });

  it('broadcasts and sends a message to an existing session', async () => {
    const { handler, events, sendMessage } = setup({
      sendMessage: async () => undefined,
      createSession: async () => 'unused',
    });
    await handler.handle({ content: 'hello', sessionId: 'session-1', targetAgent: 'cea' });
    expect(events).toEqual([{ channel: 'broadcast:chat:user-message', payload: {
      content: 'hello', sessionId: 'session-1', targetAgent: 'cea',
    } }]);
    expect(sendMessage).toHaveBeenCalledWith('session-1', 'hello', 'cea');
  });

  it('creates a default-project session and emits its ID', async () => {
    const { handler, events, createSession } = setup({
      sendMessage: async () => undefined,
      createSession: async () => 'unused',
    });
    await handler.handle({ content: 'build it' });
    expect(createSession).toHaveBeenCalledWith('default', 'build it', undefined);
    expect(events.at(-1)).toEqual({ channel: 'session:created', payload: {
      sessionId: 'session-new', projectName: 'default',
    } });
  });

  it('broadcasts the valid user message before reporting an unavailable gateway', async () => {
    const { handler, events } = setup();
    await handler.handle({ content: 'hello', projectName: 'demo' });
    expect(events.map((event) => event.channel)).toEqual([
      'broadcast:chat:user-message',
      'chat:error',
    ]);
    expect(events[1].payload).toEqual({ message: 'Session gateway not available' });
  });

  it('reports gateway failures without leaking internal error details', async () => {
    const onError = vi.fn();
    const handler = createRealtimeChatCommandHandler({
      getSessionGateway: () => ({
        sendMessage: async () => { throw new Error('private detail'); },
        createSession: async () => 'unused',
      }),
      broadcast: vi.fn(),
      emit: vi.fn(),
      onError,
    });
    const emit = vi.fn();
    const guarded = createRealtimeChatCommandHandler({
      getSessionGateway: () => ({
        sendMessage: async () => { throw new Error('private detail'); },
        createSession: async () => 'unused',
      }),
      broadcast: vi.fn(),
      emit,
      onError,
    });
    await guarded.handle({ content: 'hello', sessionId: 'session-1' });
    expect(emit).toHaveBeenCalledWith('chat:error', { message: 'Failed to process message' });
    expect(onError).toHaveBeenCalledWith('routing chat message', expect.any(Error));
    expect(handler).toBeDefined();
  });
});
