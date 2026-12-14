import type { ChatMessageCommand, ValidationResult } from './realtime-command-validation.js';
import { validateChatMessage } from './realtime-command-validation.js';

export interface RealtimeChatCommands {
  sendMessage(sessionId: string, content: string, targetAgent?: string): Promise<void>;
  createSession(projectName: string, initialPrompt: string, targetAgent?: string): Promise<string>;
}

export interface RealtimeChatCommandHandlerOptions {
  getSessionGateway: () => RealtimeChatCommands | null;
  broadcast: (event: string, payload: unknown) => void;
  emit: (event: string, payload: unknown) => void;
  onMessage?: (data: ChatMessageCommand) => void;\n  onError?: (context: string, error: unknown) => void;
}

function validated<T>(
  result: ValidationResult<T>,
  emit: RealtimeChatCommandHandlerOptions['emit'],
): T | null {
  if (!result.ok) {
    emit('chat:error', { message: result.error });
    return null;
  }
  return result.value;
}

/** Chat command orchestration independent of the Socket.IO transport. */
export function createRealtimeChatCommandHandler(options: RealtimeChatCommandHandlerOptions) {
  return {
    async handle(input: unknown): Promise<void> {
      const data = validated<ChatMessageCommand>(validateChatMessage(input), options.emit);
      if (!data) return;

      options.onError?.('received chat message', {
        sessionId: data.sessionId ?? 'new',
        projectName: data.projectName ?? 'default',
        preview: data.content.slice(0, 80),
      });
      options.broadcast('chat:user-message', data);

      const gateway = options.getSessionGateway();
      if (!gateway) {
        options.emit('chat:error', { message: 'Session gateway not available' });
        return;
      }

      try {
        if (data.sessionId) {
          await gateway.sendMessage(data.sessionId, data.content, data.targetAgent);
        } else {
          const projectName = data.projectName ?? 'default';
          const sessionId = await gateway.createSession(projectName, data.content, data.targetAgent);
          options.emit('session:created', { sessionId, projectName });
        }
      } catch (error) {
        options.onError?.('routing chat message', error);
        options.emit('chat:error', { message: 'Failed to process message' });
      }
    },
  };
}
