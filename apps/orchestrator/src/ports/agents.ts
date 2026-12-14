export interface AgentStatusSnapshot {
  configId: string;
  status: string;
}

/** Persistence capabilities required by session and realtime application services. */
export interface AgentRepository {
  setIdle(configId: string): Promise<void>;
  listStatusSnapshots(): Promise<AgentStatusSnapshot[]>;
}
