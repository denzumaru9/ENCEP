import type { PrismaClient } from '@prisma/client';
import type { AgentRepository, AgentStatusSnapshot } from '../ports/agents.js';

/** Prisma implementation of the portable agent repository contract. */
export class PrismaAgentRepository implements AgentRepository {
  constructor(private readonly db: Pick<PrismaClient, 'agent'>) {}

  async setIdle(configId: string): Promise<void> {
    await this.db.agent.update({
      where: { configId },
      data: { status: 'IDLE', sessionId: null, taskId: null },
    });
  }

  async listStatusSnapshots(): Promise<AgentStatusSnapshot[]> {
    return this.db.agent.findMany({
      select: { configId: true, status: true },
    });
  }
}
