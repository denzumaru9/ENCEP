import type { PrismaClient } from '@prisma/client';
import type { AgentLifecycleStatus, AgentMetadata, AgentRepository, AgentStatusSnapshot } from '../ports/agents.js';

/** Prisma implementation of the portable agent repository contract. */
export class PrismaAgentRepository implements AgentRepository {
  constructor(private readonly db: Pick<PrismaClient, 'agent'>) {}

  async setIdle(configId: string): Promise<void> {
    await this.db.agent.update({
      where: { configId },
      data: { status: 'IDLE', sessionId: null, taskId: null },
    });
  }

  async resetAllOffline(): Promise<void> {
    await this.db.agent.updateMany({
      data: { status: 'OFFLINE', sessionId: null, taskId: null },
    });
  }

  async upsertMetadata(agent: AgentMetadata): Promise<void> {
    await this.db.agent.upsert({
      where: { configId: agent.configId },
      update: { status: 'IDLE' },
      create: { ...agent, status: 'IDLE' },
    });
  }

  async upsertStatus(agent: AgentMetadata, status: AgentLifecycleStatus): Promise<void> {
    await this.db.agent.upsert({
      where: { configId: agent.configId },
      update: { status },
      create: { ...agent, status },
    });
  }

  async listStatusSnapshots(): Promise<AgentStatusSnapshot[]> {
    return this.db.agent.findMany({
      select: { configId: true, status: true },
    });
  }
}
