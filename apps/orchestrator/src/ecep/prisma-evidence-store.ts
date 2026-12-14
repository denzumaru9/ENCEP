import type { PrismaClient } from '@prisma/client';
import type {
  EvidenceRecord,
  EvidenceStore,
  QualityGateResult,
} from './evidence-registry.js';

/**
 * PostgreSQL-backed evidence store. Prisma is injected so callers can share
 * the orchestrator's existing connection pool and lifecycle.
 */
export class PrismaEvidenceStore implements EvidenceStore {
  constructor(private readonly prisma: PrismaClient) {}

  async append(record: EvidenceRecord): Promise<void> {
    await this.prisma.evidenceRecord.create({
      data: {
        id: record.id,
        kind: record.kind,
        outcome: record.outcome,
        commitSha: record.commitSha.toLowerCase(),
        source: record.source,
        observedAt: new Date(record.observedAt),
        summary: record.summary,
        artifactRef: record.artifactRef,
      },
    });
  }

  async list(): Promise<EvidenceRecord[]> {
    const rows = await this.prisma.evidenceRecord.findMany({
      orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      outcome: row.outcome,
      commitSha: row.commitSha,
      source: row.source,
      observedAt: row.observedAt.toISOString(),
      summary: row.summary,
      ...(row.artifactRef === null ? {} : { artifactRef: row.artifactRef }),
    }));
  }

  async saveGateResult(result: QualityGateResult): Promise<void> {
    await this.prisma.qualityGateResult.create({
      data: {
        gateId: result.gateId,
        commitSha: result.commitSha.toLowerCase(),
        status: result.status,
        evaluatedAt: new Date(result.evaluatedAt),
        evidenceIds: result.evidenceIds,
        missingKinds: result.missingKinds,
        staleEvidenceIds: result.staleEvidenceIds,
        failedEvidenceIds: result.failedEvidenceIds,
        warningEvidenceIds: result.warningEvidenceIds,
      },
    });
  }

  async listGateResults(gateId: string, commitSha: string): Promise<QualityGateResult[]> {
    const rows = await this.prisma.qualityGateResult.findMany({
      where: { gateId, commitSha: commitSha.toLowerCase() },
      orderBy: { evaluatedAt: 'desc' },
    });
    return rows.map((row) => ({
      gateId: row.gateId,
      commitSha: row.commitSha,
      status: row.status,
      evaluatedAt: row.evaluatedAt.toISOString(),
      evidenceIds: [...row.evidenceIds],
      missingKinds: [...row.missingKinds],
      staleEvidenceIds: [...row.staleEvidenceIds],
      failedEvidenceIds: [...row.failedEvidenceIds],
      warningEvidenceIds: [...row.warningEvidenceIds],
    }));
  }
}
