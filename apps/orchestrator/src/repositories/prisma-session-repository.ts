import type { PrismaClient } from '@prisma/client';
import type { SessionRecord, SessionRepository, SessionStatus, SessionSummary } from '../ports/sessions.js';

/** PostgreSQL/Prisma implementation of the portable session persistence port. */
export class PrismaSessionRepository implements SessionRepository {
  constructor(private readonly db: Pick<PrismaClient, 'session'>) {}

  async createOrActivate(input: { sessionId: string; projectName: string }): Promise<void> {
    await this.db.session.upsert({
      where: { sessionId: input.sessionId },
      update: { projectName: input.projectName, status: 'ACTIVE' },
      create: { projectName: input.projectName, sessionId: input.sessionId, status: 'ACTIVE' },
    });
  }

  async get(sessionId: string): Promise<SessionRecord | null> {
    const session = await this.db.session.findUnique({
      where: { sessionId },
      select: { sessionId: true, projectName: true, status: true },
    });
    return session ? {
      sessionId: session.sessionId,
      projectName: session.projectName,
      status: session.status as SessionStatus,
    } : null;
  }

  async listActive(): Promise<SessionSummary[]> {
    const sessions = await this.db.session.findMany({
      where: { status: { not: 'STOPPED' } },
      orderBy: { lastActive: 'desc' },
      select: { sessionId: true, projectName: true, status: true },
    });
    return sessions.map((session) => ({
      sessionId: session.sessionId,
      projectName: session.projectName,
      status: session.status.toLowerCase(),
    }));
  }

  async setStatus(sessionId: string, status: SessionStatus): Promise<void> {
    await this.db.session.update({ where: { sessionId }, data: { status } });
  }

  async setStatusesIf(ids: string[], expectedStatus: SessionStatus, nextStatus: SessionStatus): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.db.session.updateMany({
      where: { sessionId: { in: ids }, status: expectedStatus },
      data: { status: nextStatus },
    });
    return result.count;
  }
  async recoverActiveSessions(): Promise<number> {
    const result = await this.db.session.updateMany({
      where: { status: 'ACTIVE' },
      data: { status: 'IDLE' },
    });
    return result.count;
  }
}
