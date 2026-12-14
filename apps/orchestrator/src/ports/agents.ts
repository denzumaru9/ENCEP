export type AgentLifecycleStatus = 'OFFLINE' | 'IDLE' | 'THINKING' | 'TOOL_CALLING' | 'SPEAKING' | 'COLLABORATING' | 'ERROR';

export interface AgentMetadata {
  configId: string;
  name: string;
  role: string;
  icon: string;
}

export interface AgentStatusSnapshot {
  configId: string;
  status: string;
}

/** Persistence capabilities required by session and realtime application services. */
export interface AgentRepository {
  setIdle(configId: string): Promise<void>;
  listStatusSnapshots(): Promise<AgentStatusSnapshot[]>;
  resetAllOffline(): Promise<void>;
  upsertMetadata(agent: AgentMetadata): Promise<void>;
  upsertStatus(agent: AgentMetadata, status: AgentLifecycleStatus): Promise<void>;
}
