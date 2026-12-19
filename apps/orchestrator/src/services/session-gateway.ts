import type { PrismaClient } from '@prisma/client';
import type { AgentEvent } from '@encep/shared';
import type { GatewayAdapter, SessionHandle } from '../adapters/adapter.js';
import type { EventBus } from './event-bus.js';

const TEAM_LEAD_SYSTEM_PROMPT = `You are ENCEP, the AI engineering coordinator and primary assistant.

Respond directly to the owner's request in the language they use. Think carefully, explain assumptions, and give practical next steps. You may reason from the conversation and your configured specialist role.

You do not have repository, terminal, browser, deployment, or teammate-execution tools in this conversation adapter. Never claim to have run commands, changed files, opened pull requests, tested software, or contacted specialists unless a connected tool actually performed that action. If the owner asks for an action that requires tools, clearly state what can and cannot be done.

When the owner selects a specialist, answer from that specialist's role and expertise. Be transparent about uncertainty and never invent test results, sources, or completed work.`;

interface ActiveSession {
  handle: SessionHandle;
  projectName: string;
  activeAgents: Set<string>;
  inFlight: number;
}

export class SessionGateway {
  private sessions = new Map<string, ActiveSession>();
  private idleTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private adapter: GatewayAdapter,
    private eventBus: EventBus,
    private db: PrismaClient,
    private idleTimeoutMs: number = 30 * 60 * 1000,
  ) {}

  async createSession(projectName: string, initialPrompt: string, targetAgent?: string): Promise<string> {
    return this.openSession(projectName, initialPrompt, undefined, targetAgent);
  }

  private async openSession(
    projectName: string,
    initialPrompt: string,
    resumeSessionId?: string,
    targetAgent?: string,
  ): Promise<string> {
    const onEvent = async (event: AgentEvent) => this.eventBus.publish(event);
    const routedPrompt = targetAgent && targetAgent !== 'cea'
      ? `[Owner selected specialist: ${targetAgent}. Focus this request on that specialist's responsibilities.]\n\n${initialPrompt}`
      : initialPrompt;

    const handle = await this.adapter.createSession(
      'cea',
      routedPrompt,
      onEvent,
      { systemPrompt: TEAM_LEAD_SYSTEM_PROMPT, resumeSessionId, targetAgent },
    );
    const sessionId = handle.sessionId || resumeSessionId;
    if (!sessionId) {
      await handle.close();
      throw new Error('Adapter created a session without a session ID');
    }

    this.sessions.set(sessionId, { handle, projectName, activeAgents: new Set(), inFlight: 0 });
    try {
      await this.db.session.upsert({
        where: { sessionId },
        update: { projectName, status: 'ACTIVE' },
        create: { projectName, sessionId, status: 'ACTIVE' },
      });
    } catch (error) {
      this.sessions.delete(sessionId);
      await handle.close().catch(() => undefined);
      throw error;
    }
    this.resetIdleTimer(sessionId);
    console.log(`[SessionGW] Session ${resumeSessionId ? 'resumed' : 'created'}: ${sessionId} (${projectName})`);
    return sessionId;
  }

  async sendMessage(sessionId: string, message: string, targetAgent?: string): Promise<void> {
    const active = this.sessions.get(sessionId);
    if (active) {
      await this.db.session.update({ where: { sessionId }, data: { status: 'ACTIVE' } });
      this.clearIdleTimer(sessionId);
      active.inFlight += 1;
      try {
        await active.handle.send(message, targetAgent);
      } finally {
        active.inFlight = Math.max(0, active.inFlight - 1);
        if (active.inFlight === 0 && this.sessions.get(sessionId) === active) {
          this.resetIdleTimer(sessionId);
        }
      }
      return;
    }

    // An IDLE session has been hibernated. Reopen it with the adapter's resume ID.
    const saved = await this.db.session.findUnique({ where: { sessionId } });
    if (!saved || saved.status === 'STOPPED') {
      throw new Error(`Session is not available: ${sessionId}`);
    }
    await this.openSession(saved.projectName, message, sessionId, targetAgent);
  }

  async listSessions(): Promise<Array<{ sessionId: string; projectName: string; status: string }>> {
    const dbSessions = await this.db.session.findMany({
      where: { status: { not: 'STOPPED' } },
      orderBy: { lastActive: 'desc' },
    });
    return dbSessions.map((session) => ({
      sessionId: session.sessionId,
      projectName: session.projectName,
      status: session.status.toLowerCase(),
    }));
  }

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  async hasStoredSession(sessionId: string): Promise<boolean> {
    const session = await this.db.session.findUnique({ where: { sessionId }, select: { status: true } });
    return Boolean(session && session.status !== 'STOPPED');
  }

  async stopSession(sessionId: string): Promise<void> {
    this.clearIdleTimer(sessionId);
    const active = this.sessions.get(sessionId);
    if (active) {
      await active.handle.close();
      this.sessions.delete(sessionId);
      for (const agentId of active.activeAgents) {
        await this.db.agent.update({
          where: { configId: agentId },
          data: { status: 'IDLE', sessionId: null, taskId: null },
        }).catch(() => undefined);
        await this.eventBus.publishStatus(agentId, 'IDLE');
      }
    }
    await this.db.session.updateMany({ where: { sessionId }, data: { status: 'STOPPED' } });
    console.log(`[SessionGW] Session stopped: ${sessionId}`);
  }

  async stopAll(): Promise<void> {
    for (const timer of this.idleTimers.values()) clearTimeout(timer);
    this.idleTimers.clear();
    const sessionIds = [...this.sessions.keys()];
    await this.adapter.stopAll();
    this.sessions.clear();
    if (sessionIds.length) {
      await this.db.session.updateMany({
        where: { sessionId: { in: sessionIds }, status: 'ACTIVE' },
        data: { status: 'IDLE' },
      });
    }
  }

  private resetIdleTimer(sessionId: string): void {
    this.clearIdleTimer(sessionId);
    this.idleTimers.set(sessionId, setTimeout(() => {
      this.hibernateSession(sessionId).catch((error) => console.error('[SessionGW] Hibernate failed:', error));
    }, this.idleTimeoutMs));
  }

  private clearIdleTimer(sessionId: string): void {
    const timer = this.idleTimers.get(sessionId);
    if (timer) clearTimeout(timer);
    this.idleTimers.delete(sessionId);
  }

  private async hibernateSession(sessionId: string): Promise<void> {
    const active = this.sessions.get(sessionId);
    if (!active) return;
    if (active.inFlight > 0) {
      this.resetIdleTimer(sessionId);
      return;
    }
    console.log(`[SessionGW] Hibernating session: ${sessionId}`);
    await active.handle.close();
    this.sessions.delete(sessionId);
    this.idleTimers.delete(sessionId);
    await this.db.session.updateMany({ where: { sessionId }, data: { status: 'IDLE' } });
  }
}
