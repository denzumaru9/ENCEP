import { AGENT_ROLE_MAP } from '@encep/shared';

export interface ChatMessageCommand {
  content: string;
  sessionId?: string;
  projectName?: string;
  targetAgent?: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/** Validate untrusted Socket.IO chat payloads before broadcasting or routing. */
export function validateChatMessage(input: unknown): ValidationResult<ChatMessageCommand> {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Message must contain 1–10000 characters' };
  }

  const data = input as Record<string, unknown>;
  if (typeof data.content !== 'string' || !data.content.trim() || data.content.length > 10000) {
    return { ok: false, error: 'Message must contain 1–10000 characters' };
  }
  if (data.sessionId !== undefined && (typeof data.sessionId !== 'string' || !data.sessionId.trim())) {
    return { ok: false, error: 'Invalid session ID' };
  }
  if (data.projectName !== undefined && (typeof data.projectName !== 'string' || data.projectName.length > 120)) {
    return { ok: false, error: 'Project name must be 120 characters or fewer' };
  }
  if (data.targetAgent !== undefined && data.targetAgent !== '' &&
      (typeof data.targetAgent !== 'string' || !AGENT_ROLE_MAP.has(data.targetAgent))) {
    return { ok: false, error: 'Unknown target agent' };
  }

  return {
    ok: true,
    value: {
      content: data.content,
      ...(data.sessionId === undefined ? {} : { sessionId: data.sessionId }),
      ...(data.projectName === undefined ? {} : { projectName: data.projectName }),
      ...(data.targetAgent === undefined ? {} : { targetAgent: data.targetAgent }),
    },
  };
}


export interface SessionCreateCommand {
  projectName: string;
  message?: string;
}

export interface SessionIdCommand {
  sessionId: string;
}

/** Validate untrusted session:create payloads without changing transport behavior. */
export function validateSessionCreate(input: unknown): ValidationResult<SessionCreateCommand> {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Project name must contain 1–120 characters' };
  }
  const data = input as Record<string, unknown>;
  if (typeof data.projectName !== 'string' || !data.projectName.trim() ||
      data.projectName.length > 120 ||
      (data.message !== undefined &&
        (typeof data.message !== 'string' || data.message.length > 10000))) {
    return { ok: false, error: 'Project name must contain 1–120 characters' };
  }
  return {
    ok: true,
    value: {
      projectName: data.projectName,
      ...(data.message === undefined ? {} : { message: data.message }),
    },
  };
}

/** Validate untrusted session:switch and session:stop payloads. */
export function validateSessionId(input: unknown): ValidationResult<SessionIdCommand> {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'A valid session ID is required' };
  }
  const sessionId = (input as Record<string, unknown>).sessionId;
  if (typeof sessionId !== 'string' || !sessionId.trim()) {
    return { ok: false, error: 'A valid session ID is required' };
  }
  return { ok: true, value: { sessionId } };
}
