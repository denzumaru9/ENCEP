import type Redis from 'ioredis';
import type { AgentEvent } from '@encep/shared';
import { REDIS_CHANNELS, REDIS_STREAMS } from '@encep/shared';
import type { AgentEventHistoryReader, AgentEventPublisher } from '../ports/events.js';

export class EventBus implements AgentEventPublisher, AgentEventHistoryReader {
  constructor(
    private publisher: Redis,
    private subscriber: Redis,
  ) {}

  /** Dual-write: append to durable streams before live Pub/Sub notification. */
  async publish(event: AgentEvent): Promise<void> {
    const payload = JSON.stringify(event);

    await this.publisher.xadd(
      REDIS_STREAMS.EVENTS,
      'MAXLEN', '~', 10000,
      '*',
      'data', payload,
    );

    await this.publisher.xadd(
      REDIS_STREAMS.agentEvents(event.agentId),
      'MAXLEN', '~', 2000,
      '*',
      'data', payload,
    );

    await this.publisher.publish(REDIS_CHANNELS.EVENTS, payload);
    await this.publisher.publish(REDIS_CHANNELS.agentEvents(event.agentId), payload);
  }

  /** Publish agent status update. */
  async publishStatus(agentId: string, status: string): Promise<void> {
    await this.publisher.publish(
      REDIS_CHANNELS.agentStatus(agentId),
      JSON.stringify({ agentId, status, timestamp: Date.now() }),
    );
  }

  /** Subscribe to real-time events. */
  async subscribe(
    channel: string,
    callback: (event: AgentEvent) => void,
  ): Promise<void> {
    await this.subscriber.subscribe(channel);
    this.subscriber.on('message', (ch, message) => {
      if (ch === channel) {
        try {
          callback(JSON.parse(message));
        } catch {
          // Ignore non-JSON messages.
        }
      }
    });
  }

  /** Read event history from Stream for replay on reconnect. */
  async getHistory(
    streamKey: string,
    lastId: string = '0',
    count: number = 100,
  ): Promise<AgentEvent[]> {
    const requestedCount = Number.isFinite(count) ? Math.floor(count) : 100;
    const safeCount = Math.max(1, Math.min(500, requestedCount));
    const isInitialReplay = lastId === '0';
    const results = isInitialReplay
      ? await this.publisher.xrevrange(streamKey, '+', '-', 'COUNT', safeCount)
      : await this.publisher.xrange(streamKey, `(${lastId}`, '+', 'COUNT', safeCount);
    const orderedResults = isInitialReplay ? results.reverse() : results;
    return orderedResults.flatMap(([, fields]) => {
      const dataIndex = fields.indexOf('data');
      const raw = dataIndex >= 0 ? fields[dataIndex + 1] : undefined;
      if (!raw) return [];
      try {
        return [JSON.parse(raw) as AgentEvent];
      } catch {
        return [];
      }
    });
  }
}
