export type SessionStatus = 'ACTIVE' | 'IDLE' | 'STOPPED';

export interface SessionRecord {
  sessionId: string;
  projectName: string;
  status: SessionStatus;
}

export interface SessionSummary {
  sessionId: string;
  projectName: string;
  status: string;
}

/** Persistence contract consumed by the session application service. */
export interface SessionRepository {
  createOrActivate(input: { sessionId: string; projectName: string }): Promise<void>;
  get(sessionId: string): Promise<SessionRecord | null>;
  listActive(): Promise<SessionSummary[]>;
  setStatus(sessionId: string, status: SessionStatus): Promise<void>;
  setStatusesIf(ids: string[], expectedStatus: SessionStatus, nextStatus: SessionStatus): Promise<number>;
  recoverActiveSessions(): Promise<number>;
}
