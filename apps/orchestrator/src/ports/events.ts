import type { AgentEvent } from '@encep/shared';

/**
 * Application-facing event capabilities.
 *
 * Keep this contract transport-neutral: callers publish domain events without
 * depending on Redis clients, channel names, or Socket.IO types.
 */
export interface AgentEventPublisher {
  publish(event: AgentEvent): Promise<void>;
  publishStatus(agentId: string, status: string): Promise<void>;
  subscribe(channel: string, callback: (event: AgentEvent) => void): Promise<void>;
}

/**
 * Replay is deliberately a separate capability from live publication.
 * Cursors remain opaque strings owned by the selected persistence adapter.
 */
export interface AgentEventHistoryReader {
  getHistory(streamKey: string, lastId?: string, count?: number): Promise<AgentEvent[]>;
}
