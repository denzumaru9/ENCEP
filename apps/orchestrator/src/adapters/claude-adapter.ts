import { spawn } from 'child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolveWorkspaceCwd, MAX_PROVIDER_OUTPUT_LINE_BYTES, waitForProviderSessionInitialization } from './runtime-policy.js';
import type { ChildProcess } from 'child_process';
import { listSessions as sdkListSessions } from '@anthropic-ai/claude-agent-sdk';
import type { AgentEvent, EventStream } from '@aicomp/shared';
import { generateRunId, generateEventId } from '@aicomp/shared';
import type { GatewayAdapter, SessionHandle, AgentEventCallback, SessionOptions, SessionInfo } from './adapter.js';

interface ActiveCLI {
  proc: ChildProcess;
  configId: string;
  sessionId: string;
  processKey: string;
  toolUseToAgent: Map<string, string>;
  onEvent: AgentEventCallback;
  emit: (stream: EventStream, data: AgentEvent['data'], agentId?: string) => Promise<void>;
  /** Active teammate agent IDs that haven't completed yet */
  activeTeammates: Set<string>;
  /** Whether we're polling for teammate completion */
  pollingForCompletion?: boolean;
  messageQueue: Promise<void>;
}

export class ClaudeAdapter implements GatewayAdapter {
  private cliProcesses = new Map<string, ActiveCLI>();

  async createSession(
    configId: string,
    initialPrompt: string,
    onEvent: AgentEventCallback,
    options?: SessionOptions,
  ): Promise<SessionHandle> {
    const runId = generateRunId();
    let seq = 0;
    let sessionId = '';
    let activeCli: ActiveCLI | undefined;
    const processKey = randomUUID();

    const emit = async (stream: EventStream, data: AgentEvent['data'], agentId?: string) => {
      seq += 1;
      await onEvent({
        id: generateEventId(),
        agentId: agentId ?? configId,
        runId,
        seq,
        stream,
        timestamp: Date.now(),
        data,
        ...((sessionId || activeCli?.sessionId) ? { sessionKey: sessionId || activeCli!.sessionId } : {}),
      });
    };

    // Claude CLI needs an initial user turn even when the owner only creates an empty session.
    const firstMessage = initialPrompt.trim() || 'Initialize this persistent session, acknowledge readiness, and wait for the next owner instruction.';

    // Build the initial message — prepend system prompt if provided
    const fullPrompt = options?.systemPrompt
      ? JSON.stringify({
          type: 'user',
          message: {
            role: 'user',
            content: [
              { type: 'text', text: `[System Instructions]\n${options.systemPrompt}\n\n[User Message]\n${firstMessage}` },
            ],
          },
        })
      : JSON.stringify({
          type: 'user',
          message: {
            role: 'user',
            content: [{ type: 'text', text: firstMessage }],
          },
        });

    // Spawn Claude CLI in interactive mode with bidirectional JSON streaming
    // NOT using --print so the session stays alive for teammate events
    // cwd MUST be the project root (where .claude/settings.json lives) so hooks are loaded
    // Resolve from orchestrator dir (apps/orchestrator/) up to project root
    const path = await import('path');
    const projectDir = path.resolve(process.env.AICOMP_WORKSPACE_ROOT ?? path.resolve(process.cwd(), '..', '..'));
    const workingDirectory = resolveWorkspaceCwd(projectDir, options?.cwd);
    const proc = spawn('claude', [
      '--verbose',
      '--output-format', 'stream-json',
      '--input-format', 'stream-json',
      ...(options?.resumeSessionId ? ['--resume', options.resumeSessionId] : []),
    ], {
      env: {
        ...process.env,
        CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1',
      },
      cwd: workingDirectory,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    console.log(`[Claude] CLI spawned for ${configId} (PID: ${proc.pid})`);

    const cli: ActiveCLI = { proc, configId, sessionId: '', processKey, toolUseToAgent: new Map(), onEvent, emit, activeTeammates: new Set(), messageQueue: Promise.resolve() };
    activeCli = cli;
    this.cliProcesses.set(processKey, cli);

    // Parse stdout JSON lines
    let buffer = '';
    proc.stdout!.on('data', (data: Buffer) => {
      buffer += data.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.trim()) continue;
        if (Buffer.byteLength(line, 'utf8') > MAX_PROVIDER_OUTPUT_LINE_BYTES) {
          console.error(`[Claude] Oversized output line for ${configId}; terminating provider process`);
          void emit('error', { error: 'Provider output exceeded the configured limit' });
          proc.kill('SIGTERM');
          continue;
        }
        try {
          const msg = JSON.parse(line) as Record<string, unknown>;
          cli.messageQueue = cli.messageQueue
            .then(() => this.processMessage(msg, configId, emit, cli))
            .catch(async (err) => {
              console.error(`[Claude] Error processing message for ${configId}:`, err instanceof Error ? err.message : 'unknown error');
              await emit('error', { error: 'Provider output processing failed' });
            });
        } catch {
          // Ignore non-JSON diagnostic lines emitted by the CLI.
        }
      }
      if (Buffer.byteLength(buffer, 'utf8') > MAX_PROVIDER_OUTPUT_LINE_BYTES) {
        buffer = '';
        console.error(`[Claude] Incomplete output line exceeded the configured limit for ${configId}`);
        void emit('error', { error: 'Provider output exceeded the configured limit' });
        proc.kill('SIGTERM');
      }
    });

    proc.stderr!.on('data', (data: Buffer) => {
      const text = data.toString().trim();
      if (text && !text.includes('Debug:')) {
        console.log(`[Claude] ${configId} stderr: ${text.slice(0, 200)}`);
      }
    });

    proc.on('close', (code) => {
      console.log(`[Claude] CLI process for ${configId} exited (code: ${code})`);
      // Mark any still-active teammates as completed
      if (cli.activeTeammates.size > 0) {
        console.log(`[Claude] Marking ${cli.activeTeammates.size} teammates as completed on exit`);
        for (const name of cli.activeTeammates) {
          emit('lifecycle', { phase: 'end' }, name).catch(() => {});
        }
        cli.activeTeammates.clear();
      }
      this.cliProcesses.delete(processKey);
      emit('lifecycle', { phase: 'end' }).catch(() => {});
    });

    // Register startup failure handlers before writing, so a fast CLI exit cannot
    // race past the initialization wait and leave a stale process entry.
    const startup = waitForProviderSessionInitialization(proc, () => cli.sessionId);
    try {
      proc.stdin!.write(fullPrompt + '\\n');
      await startup;
    } catch (error) {
      this.cliProcesses.delete(processKey);
      proc.kill('SIGTERM');
      throw error;
    }

    sessionId = cli.sessionId;

    await emit('lifecycle', { phase: 'start' });

    const handle: SessionHandle = {
      sessionId,
      configId,
      send: async (message: string, targetAgent?: string) => {
        const entry = this.cliProcesses.get(processKey);
        if (!entry?.proc.stdin?.writable) {
          throw new Error(`CLI process for ${configId} is not writable`);
        }
        const routedMessage = targetAgent && targetAgent !== 'cea'
          ? `[Route this request to the ${targetAgent} specialist. Keep the work within that specialist's scope.]\n\n${message}`
          : message;
        const msg = JSON.stringify({
          type: 'user',
          message: {
            role: 'user',
            content: [{ type: 'text', text: routedMessage }],
          },
        });
        const writable = entry.proc.stdin;
        if (!writable) throw new Error(`CLI process for ${configId} has no writable input stream`);
        if (!writable.write(msg + '\n')) await once(writable, 'drain');
      },
      close: async () => {
        const entry = this.cliProcesses.get(processKey);
        if (entry) {
          entry.proc.stdin?.end();
          entry.proc.kill();
          this.cliProcesses.delete(processKey);
        }
      },
    };

    return handle;
  }

  /** Process a single JSON message from the CLI stdout */
  private async processMessage(
    msg: Record<string, unknown>,
    configId: string,
    emit: (stream: EventStream, data: AgentEvent['data'], agentId?: string) => Promise<void>,
    cli: ActiveCLI,
  ): Promise<void> {
    const type = msg.type as string;
    const subtype = (msg.subtype as string) ?? '';
    // Log every message type for debugging (with content preview for assistants)
    if (type === 'assistant') {
      const message = msg.message as Record<string, unknown>;
      const content = message?.content as Array<Record<string, unknown>>;
      const preview = content?.map(b => b.type === 'text' ? `text:"${(b.text as string)?.slice(0, 80)}"` : `tool:${b.name}`).join(', ') ?? '';
      console.log(`[Claude] MSG: type=${type} parent=${msg.parent_tool_use_id ?? 'none'} content=[${preview}]`);
    } else if (type !== 'user' || (msg.tool_use_result as Record<string, unknown>)) {
      console.log(`[Claude] MSG: type=${type} subtype=${subtype} parent=${msg.parent_tool_use_id ?? 'none'}`);
    } else if (type === 'user') {
      // Check for tool results with content
      const message = msg.message as Record<string, unknown>;
      const content = message?.content as Array<Record<string, unknown>>;
      if (content) {
        for (const block of content) {
          if (block.type === 'tool_result') {
            const text = typeof block.content === 'string' ? block.content.slice(0, 80) : JSON.stringify(block.content)?.slice(0, 80);
            console.log(`[Claude] MSG: type=user tool_result for=${block.tool_use_id} content="${text}"`);
          }
        }
      }
    }

    if (type === 'system') {
      const subtype = msg.subtype as string;

      if (subtype === 'init') {
        const sid = msg.session_id as string;
        if (sid) {
          cli.sessionId = sid;
          console.log(`[Claude] Session init for ${configId}: ${sid}`);
        }
      } else if (subtype === 'task_started') {
        const taskDesc = (msg.description as string) ?? '';
        const toolUseId = msg.tool_use_id as string | undefined;
        const agentId = this.resolveAgentId(msg, toolUseId, cli);
        const taskType = msg.task_type as string;
        console.log(`[Claude] ${taskType === 'in_process_teammate' ? 'TEAMMATE' : 'Agent'} started: ${agentId} — "${taskDesc.slice(0, 60)}"`);
        await emit('lifecycle', { phase: 'start', taskId: msg.task_id, taskType }, agentId);
        await emit('assistant', { text: `Working on: ${taskDesc}` }, agentId);
      } else if (subtype === 'task_progress') {
        const toolUseId = msg.tool_use_id as string | undefined;
        const agentId = this.resolveAgentId(msg, toolUseId, cli);
        const lastTool = msg.last_tool_name as string | undefined;
        if (lastTool) {
          await emit('tool', { tool: lastTool, phase: 'start' }, agentId);
          await emit('tool', { tool: lastTool, phase: 'end' }, agentId);
        }
        const summary = msg.summary as string | undefined;
        if (summary) {
          await emit('assistant', { text: summary }, agentId);
        }
        await emit('lifecycle', { phase: 'thinking' }, agentId);
      } else if (subtype === 'task_notification') {
        const status = msg.status as string;
        const summary = (msg.summary as string) ?? '';
        const toolUseId = msg.tool_use_id as string | undefined;
        const agentId = this.resolveAgentId(msg, toolUseId, cli);
        if (summary) {
          await emit('assistant', { text: summary }, agentId);
        }
        if (status === 'failed') {
          await emit('error', { error: 'Task failed' }, agentId);
        }
        await emit('lifecycle', { phase: 'end' }, agentId);
        if (toolUseId) cli.toolUseToAgent.delete(toolUseId);
        console.log(`[Claude] ${agentId} completed (${status})`);
      }
    } else if (type === 'assistant') {
      const message = msg.message as Record<string, unknown>;
      const content = message?.content as Array<Record<string, unknown>>;
      if (!content) return;

      // Check if this is from a teammate (parent_tool_use_id present)
      const parentToolUseId = msg.parent_tool_use_id as string | undefined;
      const agentId = parentToolUseId ? cli.toolUseToAgent.get(parentToolUseId) : undefined;

      await emit('lifecycle', { phase: 'thinking' }, agentId);
      for (const block of content) {
        if (block.type === 'text') {
          await emit('assistant', { text: block.text as string }, agentId);
        } else if (block.type === 'tool_use') {
          const toolName = block.name as string;
          const toolId = block.id as string;
          const input = block.input as Record<string, unknown>;

          if (toolName === 'Agent') {
            const agentName = (input.name as string) ?? (input.subagent_type as string);
            if (agentName) {
              cli.toolUseToAgent.set(toolId, agentName);
              const teamName = input.team_name as string | undefined;
              console.log(`[Claude] Agent call ${toolId} → ${agentName}${teamName ? ` (team: ${teamName})` : ''}`);
            }
          } else if (toolName === 'TeamCreate') {
            console.log(`[Claude] TeamCreate: ${input.team_name}`);
          } else if (toolName === 'SendMessage') {
            const to = (input.to as string) ?? (input.recipient as string);
            console.log(`[Claude] SendMessage to: ${to}`);
            // Emit as communication event so the UI can show agent-to-agent lines
            if (to && agentId) {
              await emit('assistant', { text: `[Message to ${to}]` }, agentId);
            }
          }

          await emit('tool', { tool: toolName, phase: 'start', toolArgs: input }, agentId);
          await emit('tool', { tool: toolName, phase: 'end' }, agentId);
        }
      }
    } else if (type === 'result') {
      console.log(`[Claude] Result: ${msg.subtype} (${cli.activeTeammates.size} active teammates)`);
      // CEA status is managed by hooks (SubagentStart sets THINKING, last SubagentStop sets IDLE)
      // If teammates are still active, start polling for their completion
      if (cli.activeTeammates.size > 0 && !cli.pollingForCompletion) {
        cli.pollingForCompletion = true;
        this.pollTeammateCompletion(cli, emit);
      }
    } else if (type === 'user') {
      // Log all user messages for debugging
      const toolResult = msg.tool_use_result as Record<string, unknown> | undefined;
      if (toolResult) {
        console.log(`[Claude] USER tool_use_result: status=${toolResult.status} name=${toolResult.name} agentId=${toolResult.agentId} teammates=${cli.activeTeammates.size}`);
      }
      if (toolResult?.status === 'teammate_spawned') {
        const name = toolResult.name as string;
        const teamName = toolResult.team_name as string;
        cli.activeTeammates.add(name);
        console.log(`[Claude] Teammate confirmed: ${name}@${teamName} (${cli.activeTeammates.size} active)`);
      } else if (toolResult?.status === 'completed' && toolResult.agentId) {
        // Teammate completed — resolve which agent from the tool call mapping
        const resolvedAgent = this.resolveCompletedTeammate(toolResult, msg, cli);
        if (resolvedAgent) {
          cli.activeTeammates.delete(resolvedAgent);
          console.log(`[Claude] ✅ Teammate completed: ${resolvedAgent} (${cli.activeTeammates.size} remaining)`);
          await emit('lifecycle', { phase: 'end' }, resolvedAgent);
        }
      }

      // Also check message.content for tool_result blocks (teammate results come back this way)
      const message = msg.message as Record<string, unknown> | undefined;
      const content = message?.content as Array<Record<string, unknown>> | undefined;
      if (content) {
        for (const block of content) {
          if (block.type === 'tool_result') {
            const toolUseId = block.tool_use_id as string;
            const agentName = cli.toolUseToAgent.get(toolUseId);
            const blockContent = typeof block.content === 'string' ? block.content.slice(0, 60) : '';
            console.log(`[Claude] USER tool_result block: tool_use_id=${toolUseId} mapped_agent=${agentName ?? 'unknown'} active=${[...cli.activeTeammates].join(',')} content="${blockContent}"`);
            if (agentName) {
              cli.activeTeammates.delete(agentName);
              console.log(`[Claude] ✅ Teammate completed (tool_result): ${agentName} (${cli.activeTeammates.size} remaining)`);
              await emit('lifecycle', { phase: 'end' }, agentName);
            }
          }
        }
      }
    }
  }

  /** Resolve which teammate completed from a tool_use_result */
  private resolveCompletedTeammate(toolResult: Record<string, unknown>, msg: Record<string, unknown>, cli: ActiveCLI): string | undefined {
    // Try direct name from toolResult
    if (typeof toolResult.name === 'string') return toolResult.name;
    // Try matching agentId to tool_use mapping
    const message = msg.message as Record<string, unknown> | undefined;
    const content = message?.content as Array<Record<string, unknown>> | undefined;
    if (content) {
      for (const block of content) {
        const tuId = block.tool_use_id as string | undefined;
        if (tuId && cli.toolUseToAgent.has(tuId)) {
          return cli.toolUseToAgent.get(tuId);
        }
      }
    }
    return undefined;
  }

  /** Poll for teammate process completion by checking child processes */
  private pollTeammateCompletion(
    cli: ActiveCLI,
    emit: (stream: EventStream, data: AgentEvent['data'], agentId?: string) => Promise<void>,
  ): void {
    const parentPid = cli.proc.pid;
    if (!parentPid) return;

    const interval = setInterval(async () => {
      if (cli.activeTeammates.size === 0) {
        clearInterval(interval);
        cli.pollingForCompletion = false;
        return;
      }

      try {
        // Check if any child claude processes of the parent are still running
        const { execSync } = await import('child_process');
        const result = execSync(`pgrep -P ${parentPid} 2>/dev/null || true`, { encoding: 'utf-8' }).trim();
        const childPids = result.split('\n').filter(p => p.trim());

        // Also check for teammate processes (not direct children, but spawned by the parent's children)
        const allClaude = execSync(`ps aux | grep "claude.*model.*sonnet" | grep -v grep | wc -l`, { encoding: 'utf-8' }).trim();
        const teammateCount = parseInt(allClaude) || 0;

        if (teammateCount === 0 && cli.activeTeammates.size > 0) {
          console.log(`[Claude] All teammate processes exited — marking ${cli.activeTeammates.size} as completed`);
          for (const name of cli.activeTeammates) {
            await emit('lifecycle', { phase: 'end' }, name);
            console.log(`[Claude] Teammate completed (via poll): ${name}`);
          }
          cli.activeTeammates.clear();
          clearInterval(interval);
          cli.pollingForCompletion = false;
        }
      } catch {
        // ps/pgrep failed — ignore
      }
    }, 5000); // Poll every 5 seconds
  }

  async listSessions(): Promise<SessionInfo[]> {
    try {
      const sessions = await sdkListSessions();
      return sessions.map((s) => ({
        sessionId: s.sessionId,
        summary: s.summary,
        lastModified: s.lastModified,
        cwd: s.cwd,
        gitBranch: s.gitBranch,
        createdAt: s.createdAt,
      }));
    } catch (err) {
      console.error('[Claude] Failed to list sessions:', err);
      return [];
    }
  }

  async stop(handle: SessionHandle): Promise<void> {
    await handle.close();
  }

  async stopAll(): Promise<void> {
    for (const [, entry] of this.cliProcesses) {
      entry.proc.stdin?.end();
      entry.proc.kill();
    }
    this.cliProcesses.clear();
  }

  /** Resolve agent ID from task events */
  private resolveAgentId(msg: Record<string, unknown>, toolUseId: string | undefined, cli: ActiveCLI): string {
    if (typeof msg.subagent_type === 'string') return msg.subagent_type;
    if (toolUseId && cli.toolUseToAgent.has(toolUseId)) {
      return cli.toolUseToAgent.get(toolUseId)!;
    }
    const desc = (msg.description as string) ?? '';
    if (msg.task_type === 'in_process_teammate') {
      const colonIdx = desc.indexOf(':');
      if (colonIdx > 0) {
        const name = desc.slice(0, colonIdx).trim();
        if (name) return name;
      }
    }
    return extractAgentId(desc || (msg.summary as string));
  }
}

/** Extract agent ID from description text */
function extractAgentId(desc: string | undefined): string {
  if (!desc) return 'subagent';
  const match = desc.match(/^\[?([a-z][\w-]*)\]?/i);
  return match?.[1] ?? 'subagent';
}
