import { Prisma, type PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { assembleProductServiceBlueprint } from '../engine/product-service-blueprint.js';

function objectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AuthError('Request body must be a JSON object', 400);
  return input as Record<string, unknown>;
}
function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new AuthError(`${field} is invalid`, 400);
  return value.trim();
}
function onlyKeys(body: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(body)) if (!allowed.includes(key)) throw new AuthError(`Unknown blueprint field: ${key}`, 400);
}

async function assertNotEmergencyStopped(tx: Prisma.TransactionClient, creatorId: string): Promise<void> {
  const state = await tx.creatorSafetyState.findUnique({ where: { creatorId }, select: { emergencyStopped: true } });
  if (state?.emergencyStopped) throw new AuthError('JARVIS is stopped by the creator emergency control', 423);
}

export class ProductServiceBlueprintService {
  constructor(private readonly db: PrismaClient) {}

  async create(creatorId: string, opportunityId: string, input: unknown) {
    const body = objectInput(input);
    onlyKeys(body, ['kind', 'title', 'customerSegment', 'problemStatement', 'desiredOutcome', 'creatorAssumptions']);
    const kind = body.kind;
    if (kind !== 'PRODUCT' && kind !== 'SERVICE') throw new AuthError('kind must be PRODUCT or SERVICE', 400);
    if (body.creatorAssumptions !== undefined &&
        (!Array.isArray(body.creatorAssumptions) || body.creatorAssumptions.length > 30)) {
      throw new AuthError('creatorAssumptions must contain at most 30 items', 400);
    }
    const creatorAssumptions = (body.creatorAssumptions ?? []).map((value, index) =>
      text(value, `creatorAssumptions[${index}]`, 1000),
    );
    return this.db.$transaction(async (tx) => {
    await assertNotEmergencyStopped(tx, creatorId);
    const opportunity = await tx.opportunityRecord.findFirst({
      where: { id: opportunityId, creatorId },
      include: {
        evidenceReferences: {
          include: {
            evidenceReference: {
              select: {
                id: true, excerpt: true,
                record: { select: { freshnessState: true, source: { select: { policyState: true } } } },
              },
            },
          },
        },
      },
    });
    if (!opportunity) throw new AuthError('Opportunity not found', 404);
    if (opportunity.reviewStatus !== 'REVIEWED') {
      throw new AuthError('Opportunity must be reviewed by the Creator before blueprint creation', 409);
    }
    const assembled = assembleProductServiceBlueprint({
      opportunityId,
      kind,
      title: text(body.title, 'title', 120),
      customerSegment: text(body.customerSegment, 'customerSegment', 300),
      problemStatement: text(body.problemStatement, 'problemStatement', 2000),
      desiredOutcome: text(body.desiredOutcome, 'desiredOutcome', 2000),
      creatorAssumptions,
      evidence: opportunity.evidenceReferences.flatMap((link) => {
        const excerpt = link.evidenceReference.excerpt;
        if (!excerpt?.trim()) return [];
        return [{
          id: link.evidenceReference.id,
          excerpt,
          freshness: link.evidenceReference.record.freshnessState,
          sourcePolicy: link.evidenceReference.record.source.policyState,
        }];
      }),
    });
      const evidenceSnapshot = assembled.evidence as unknown as Prisma.InputJsonValue;
      const blueprint = await tx.productServiceBlueprint.create({
        data: {
          creatorId, opportunityId, kind,
          title: assembled.title,
          customerSegment: assembled.customerSegment,
          problemStatement: assembled.problemStatement,
          desiredOutcome: assembled.desiredOutcome,
          evidenceSnapshot,
          creatorAssumptions: assembled.creatorAssumptions,
          missingInformation: assembled.missingInformation,
          assemblerVersion: assembled.assemblerVersion,
          status: assembled.status === 'INCOMPLETE' ? 'INCOMPLETE' : 'NEEDS_REVIEW',
        },
      });
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'product_service_blueprint.create', outcome: 'success',
          metadata: { blueprintId: blueprint.id, opportunityId, evidenceCount: assembled.evidence.length } },
      });
      return blueprint;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async list(creatorId: string, limit = 20) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new AuthError('limit must be from 1 to 50', 400);
    return this.db.productServiceBlueprint.findMany({
      where: { creatorId }, orderBy: { updatedAt: 'desc' }, take: limit,
    });
  }

  async get(creatorId: string, id: string) {
    const blueprint = await this.db.productServiceBlueprint.findFirst({
      where: { id, creatorId },
      include: { opportunity: { select: { id: true, category: true, reviewStatus: true } } },
    });
    if (!blueprint) throw new AuthError('Blueprint not found', 404);
    return blueprint;
  }

  async review(creatorId: string, id: string, input: unknown) {
    const body = objectInput(input);
    onlyKeys(body, ['status', 'note']);
    const allowed = ['APPROVED_FOR_PLANNING', 'REJECTED'] as const;
    if (!allowed.includes(body.status as typeof allowed[number])) {
      throw new AuthError('status must be APPROVED_FOR_PLANNING or REJECTED', 400);
    }
    const status = body.status as typeof allowed[number];
    const note = body.note === undefined || body.note === null ? null : text(body.note, 'note', 2000);
    return this.db.$transaction(async (tx) => {
      await assertNotEmergencyStopped(tx, creatorId);
      const current = await tx.productServiceBlueprint.findFirst({ where: { id, creatorId } });
      if (!current) throw new AuthError('Blueprint not found', 404);
      if (current.status === 'INCOMPLETE' || current.status === 'ARCHIVED') {
        throw new AuthError('Blueprint cannot be reviewed in its current state', 409);
      }
      const changed = await tx.productServiceBlueprint.updateMany({
        where: { id, creatorId, status: { notIn: ['INCOMPLETE', 'ARCHIVED'] } },
        data: { status, reviewNote: note, reviewedAt: new Date() },
      });
      if (changed.count !== 1) {
        throw new AuthError('Blueprint state changed; reload it before reviewing', 409);
      }
      const updated = await tx.productServiceBlueprint.findFirst({ where: { id, creatorId } });
      if (!updated) throw new AuthError('Blueprint not found', 404);
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'product_service_blueprint.review', outcome: 'success',
          metadata: { blueprintId: id, status } },
      });
      return updated;
    });
  }
}
