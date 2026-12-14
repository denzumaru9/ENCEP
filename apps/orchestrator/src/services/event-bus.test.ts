import { describe, expect, it, vi } from 'vitest';
import type Redis from 'ioredis';
import type { AgentEvent } from '@encep/shared';
import { REDIS_CHANNELS, REDIS_STREAMS } from '@encep/shared';
import { EventBus } from './event-bus.js';

function createRedis() {
  const listeners = new Map<string, (...args: string[]) => void>();
  const redis = {
    xadd: vi.fn().mockResolvedValue('1-0'),
    publish: vi.fn().mockResolvedValue(1),
    subscribe: vi.fn().mockResolvedValue(1),
    xrevrange: vi.fn().mockResolvedValue([]),
    xrange: vi.fn().mockResolvedValue([]),
    on: vi.fn((event: string, listener: (...args: string[]) => void) => {
      listeners.set(event, listener);
      return redis;
    }),
    emitMessage(channel: string, message: string) {
      listeners.get('message')?.(channel, message);
    },
  };
  return redis;
}

const event: AgentEvent = {
  id: 'event-1',
  agentId: 'backend-engineer',
  runId: 'run-1',
  seq: 1,
  stream: 'tool',
  timestamp: 1,
  data: { tool: 'Read', phase: 'start' },
};

describe('EventBus', () => {
  it('appends global and agent history before publishing live notifications', async () => {
    const publisher = createRedis();
    const bus = new EventBus(publisher as unknown as Redis, createRedis() as unknown as Redis);

    await bus.publish(event);

    expect(publisher.xadd.mock.calls).toEqual([
      [REDIS_STREAMS.EVENTS, 'MAXLEN', '~', 10000, '*', 'data', JSON.stringify(event)],
      [REDIS_STREAMS.agentEvents(event.agentId), 'MAXLEN', '~', 2000, '*', 'data', JSON.stringify(event)],
    ]);
    expect(publisher.publish.mock.calls).toEqual([
      [REDIS_CHANNELS.EVENTS, JSON.stringify(event)],
      [REDIS_CHANNELS.agentEvents(event.agentId), JSON.stringify(event)],
    ]);
    expect(publisher.xadd.mock.invocationCallOrder[1]).toBeLessThan(publisher.publish.mock.invocationCallOrder[0]);
  });

  it('uses an exclusive cursor for incremental replay and clamps the requested count', async () => {
    const publisher = createRedis();
    publisher.xrange.mockResolvedValue([['2-0', ['data', JSON.stringify(event)]]]);
    const bus = new EventBus(publisher as unknown as Redis, createRedis() as unknown as Redis);

    await expect(bus.getHistory('stream-key', '1-0', 900)).resolves.toEqual([event]);
    expect(publisher.xrange).toHaveBeenCalledWith('stream-key', '(1-0', '+', 'COUNT', 500);
  });

  it('returns initial replay in chronological order and ignores malformed entries', async () => {
    const publisher = createRedis();
    publisher.xrevrange.mockResolvedValue([
      ['3-0', ['data', JSON.stringify({ ...event, id: 'newer' })]],
      ['2-0', ['data', '{invalid']],
      ['1-0', ['data', JSON.stringify({ ...event, id: 'older' })]],
    ]);
    const bus = new EventBus(publisher as unknown as Redis, createRedis() as unknown as Redis);

    await expect(bus.getHistory('stream-key', '0', 50)).resolves.toEqual([
      { ...event, id: 'older' },
      { ...event, id: 'newer' },
    ]);
    expect(publisher.xrevrange).toHaveBeenCalledWith('stream-key', '+', '-', 'COUNT', 50);
  });

  it('delivers only messages from the subscribed channel', async () => {
    const subscriber = createRedis();
    const callback = vi.fn();
    const bus = new EventBus(createRedis() as unknown as Redis, subscriber as unknown as Redis);

    await bus.subscribe(REDIS_CHANNELS.EVENTS, callback);
    subscriber.emitMessage('another-channel', JSON.stringify(event));
    subscriber.emitMessage(REDIS_CHANNELS.EVENTS, JSON.stringify(event));

    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(event);
  });
});
