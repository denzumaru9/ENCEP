import type { SessionCreateCommand, SessionIdCommand, ValidationResult } from './realtime-command-validation.js';
import { validateSessionCreate, validateSessionId } from './realtime-command-validation.js';

export interface RealtimeSessionCommands {
  createSession(projectName: string, initialPrompt: string): Promise<string>;
  hasStoredSession(sessionId: string): Promise<boolean>;
  stopSession(sessionId: string): Promise<void>;
}

export interface RealtimeCommandHandlersOptions {
  getSessionGateway: () => RealtimeSessionCommands | null;
  emit: (event: string, payload: unknown) => void;
  onError?: (context: string, error: unknown) => void;
}

export interface RealtimeSessionCommandHandlers {
  create(input: unknown): Promise<void>;
  switch(input: unknown): Promise<void>;
  stop(input: unknown): Promise<void>;
}

function emitValidationError<T>(
  validation: ValidationResult<T>,
  emit: RealtimeCommandHandlersOptions['emit'],
): T | null {
  if (!validation.ok) {
    emit('chat:error', { message: validation.error });
    return null;
  }
  return validation.value;
}

/** Application-level session command orchestration, independent of Socket.IO. */
export function createRealtimeSessionCommandHandlers(
  options: RealtimeCommandHandlersOptions,
): RealtimeSessionCommandHandlers {
  return {
    async create(input: unknown): Promise<void> {
      const data = emitValidationError<SessionCreateCommand>(validateSessionCreate(input), options.emit);
      if (!data) return;
      const gateway = options.getSessionGateway();
      if (!gateway) {
        options.emit('chat:error', { message: 'Session gateway not available' });
        return;
      }
      try {
        const sessionId = await gateway.createSession(data.projectName, data.message ?? 'Hello');
        options.emit('session:created', { sessionId, projectName: data.projectName });
      } catch (error) {
        options.onError?.('creating session', error);
        options.emit('chat:error', { message: 'Failed to create session' });
      }
    },

    async switch(input: unknown): Promise<void> {
      const data = emitValidationError<SessionIdCommand>(validateSessionId(input), options.emit);
      if (!data) return;
      const gateway = options.getSessionGateway();
      if (!gateway) {
        options.emit('chat:error', { message: 'Session gateway not available' });
        return;
      }
      try {
        if (await gateway.hasStoredSession(data.sessionId)) {
          options.emit('session:switched', { sessionId: data.sessionId });
        } else {
          options.emit('chat:error', { message: `Session ${data.sessionId} not found` });
        }
      } catch (error) {
        options.onError?.('switching session', error);
        options.emit('chat:error', { message: 'Failed to switch session' });
      }
    },

    async stop(input: unknown): Promise<void> {
      const data = emitValidationError<SessionIdCommand>(validateSessionId(input), options.emit);
      if (!data) return;
      const gateway = options.getSessionGateway();
      if (!gateway) {
        options.emit('chat:error', { message: 'Session gateway not available' });
        return;
      }
      try {
        await gateway.stopSession(data.sessionId);
        options.emit('session:stopped', { sessionId: data.sessionId });
      } catch (error) {
        options.onError?.('stopping session', error);
        options.emit('chat:error', { message: `Failed to stop session ${data.sessionId}` });
      }
    },
  };
}
