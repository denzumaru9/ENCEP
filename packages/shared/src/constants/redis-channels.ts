export const REDIS_CHANNELS = {
  /** Global event stream (all agents) */
  EVENTS: 'encep:events',
  /** Per-agent event stream: encep:agent:{configId}:events */
  agentEvents: (configId: string) => `encep:agent:${configId}:events`,
  /** Per-agent status: encep:agent:{configId}:status */
  agentStatus: (configId: string) => `encep:agent:${configId}:status`,
  /** Task status changes */
  TASK_UPDATES: 'encep:tasks:updates',
  /** User-agent chat messages */
  CHAT_MESSAGES: 'encep:chat:messages',
  /** Collaboration lifecycle events */
  COLLABORATIONS: 'encep:collaborations',
  /** Per-collaboration message stream */
  collaborationMessages: (collabId: string) =>
    `encep:collaboration:${collabId}:messages`,
} as const;

/** Redis Stream keys (persistent) */
export const REDIS_STREAMS = {
  /** Main event stream for history/replay */
  EVENTS: 'encep:events:stream',
  /** Per-agent event stream */
  agentEvents: (configId: string) => `encep:agent:${configId}:stream`,
  /** Collaboration event history */
  COLLABORATIONS: 'encep:collaborations:stream',
} as const;
