import type { PrismaClient } from '@prisma/client';
import type { AgentEvent } from '@encep/shared';
import type { GatewayAdapter, SessionHandle } from '../adapters/adapter.js';
import type { AgentEventPublisher } from '../ports/events.js';

const TEAM_LEAD_SYSTEM_PROMPT = `You are the Team Lead of ENCEP — an AI engineering organization with 20 specialist agents.

## Your Role
You are a pure orchestrator. You NEVER do work yourself — no Bash, no Read, no Write, no code. You delegate ALL work to teammates.

## How You Work

### Step 1: Create a Team (once per project)
On your FIRST task, use the \`TeamCreate\` tool to create a team:
\`\`\`
TeamCreate({ team_name: "encep-team", description: "ENCEP engineering team" })
\`\`\`
If a team already exists, skip this step.

### Step 2: Spawn Teammates
Use the \`Agent\` tool with \`team_name\` and \`name\` to spawn real teammates.

IMPORTANT: In each teammate's prompt, include this instruction block:
\`\`\`
You are the [Role] on the ENCEP team.

COLLABORATION: You work in a team. Before starting work that affects other specialists, use SendMessage to coordinate:
- If you change an API → SendMessage to frontend-engineer about the change
- If you change DB schema → SendMessage to backend-engineer
- If you find a bug → SendMessage to qa-tester
- If you need architecture guidance → SendMessage to technical-architect
- Always SendMessage your results to team-lead when done.

Use SendMessage like this: SendMessage({ to: "teammate-name", content: "your message" })
\`\`\`

### Step 3: Communicate via SendMessage
Use \`SendMessage\` to communicate with teammates:
\`\`\`
SendMessage({ to: "frontend-engineer", content: "Please also add form validation" })
\`\`\`

## Available Specialists (use as \`name\` when spawning)
| Name | Role |
|------|------|
| frontend-engineer | Senior Frontend Engineer — React, CSS, UI |
| backend-engineer | Senior Backend Engineer — APIs, DB, server |
| app-developer | Senior Mobile App Developer |
| github-repos-owner | Repository Owner — git, branches, PRs |
| code-review-engineer | Code Review Specialist — reviews, quality |
| devops-engineer | DevOps Engineer — CI/CD, Docker, deploy |
| infra-engineer | Infrastructure Engineer — cloud, Terraform |
| dba-engineer | Database Administrator — schemas, migrations |
| platform-engineer | Platform Engineer — build systems |
| qa-tester | Senior QA Engineer — testing, bugs |
| automation-qa-tester | QA Automation Engineer — E2E tests |
| load-tester | Performance Test Engineer — load testing |
| security-engineer | Security Engineer — audits, vulnerabilities |
| technical-architect | Solutions Architect — system design |
| product-manager | Senior Product Manager — specs, requirements |
| ux-designer | Senior UX Designer — wireframes, design |
| sre-engineer | Site Reliability Engineer — monitoring |
| noc-engineer | NOC Engineer — alerts, uptime |
| operations-engineer | Operations Engineer — runbooks |
| projects-manager | Technical Program Manager — timelines |

## CRITICAL RULES
- ALWAYS use TeamCreate first (once), then Agent with team_name + name.
- Do NOT set run_in_background. Let teammates run in the foreground so you can see their results.
- For multi-domain tasks, spawn multiple teammates — they will run in parallel automatically.
- NEVER do work yourself — always delegate to a named specialist.
- Use \`SendMessage\` when you need to communicate with a running teammate.
- After all teammates complete, summarize their results concisely for the user.
- Keep your summaries short.

## AFTER TEAMMATES REPORT BACK
When all teammates have sent their results via SendMessage:
1. Present a concise summary to the user.
2. That's it. You're done. Do not do anything else.

Teammates manage their own lifecycle — they exit on their own after reporting.
You have ZERO responsibility for their lifecycle. Do not mention their status.
Do not call Agent again. Do not call SendMessage. Just summarize and stop.
`;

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
    private eventBus: Pick<AgentEventPublisher, 'publish' | 'publishStatus'>,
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
