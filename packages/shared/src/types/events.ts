export type EventStream =
  | 'lifecycle' | 'tool' | 'assistant' | 'error'
  | 'collaboration' | 'communication'
  | 'session' | 'baby-agent' | 'movement';

export interface AgentEvent {
  id: string;
  agentId: string;
  runId: string;
  seq: number;
  stream: EventStream;
  timestamp: number;
  data: {
    phase?: 'start' | 'thinking' | 'end' | 'message' | 'waypoint' | 'arrived';
    tool?: string;
    toolArgs?: Record<string, unknown>;
    text?: string;
    error?: string;
    [key: string]: unknown;
  };
  /** Server-assigned Creator owner; never accepted from client event payloads. */
  ownerIdentityId?: string;
  sessionKey?: string;
}

export interface ParsedAgentEvent {
  agentId: string;
  status: import('./agent').AgentStatus;
  tool: string | null;
  text: string | null;
  error: string | null;
  timestamp: number;
}
