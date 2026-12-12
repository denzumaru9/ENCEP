import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';

const MAX_TITLE = 160;
const MAX_CONTENT_CHARS = 12_000;
const MAX_QUERY_CHARS = 200;
const MAX_RESULTS = 10;
const CHUNK_SIZE = 1_200;
const CHUNK_OVERLAP = 120;
const SECRET_TEXT = /\b(password|access token|refresh token|recovery code|api key|private key|secret key)\b/i;
const SECRET_VALUE = /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/;


type SearchRow = {
  id: string;
  recordId: string;
  title: string;
  sourceId: string;
  version: number;
  freshnessState: string;
  retrievedAt: Date;
  locator: string;
  content: string;
  contentHash: string;
  trustClass: string;
  rank: number;
};

function bodyObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AuthError('Request body must be a JSON object', 400);
  }
  return input as Record<string, unknown>;
}

function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw new AuthError(`${field} must be text`, 400);
  const result = value.trim();
  if (!result || result.length > max) throw new AuthError(`${field} is required or too long`, 400);
  return result;
}

function rejectUnknownFields(input: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new AuthError(`Unknown knowledge field: ${key}`, 400);
  }
}

function hash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function splitText(value: string): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < value.length) {
    let end = Math.min(start + CHUNK_SIZE, value.length);
    if (end < value.length) {
      const boundary = value.lastIndexOf(' ', end);
      if (boundary > start + Math.floor(CHUNK_SIZE * 0.6)) end = boundary;
    }
    const chunk = value.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= value.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }
  return chunks;
}

export class KnowledgeService {
  constructor(private readonly db: PrismaClient) {}

  async createTextRecord(creatorId: string, input: unknown, idempotencyKey: string) {
    const body = bodyObject(input);
    rejectUnknownFields(body, ['title', 'content', 'language', 'sourceKey']);
    const title = requiredText(body.title, 'title', MAX_TITLE);
    const content = requiredText(body.content, 'content', MAX_CONTENT_CHARS);
    if (SECRET_TEXT.test(content) || SECRET_VALUE.test(content)) {
      throw new AuthError('Credential-like information cannot be stored in the knowledge base', 400);
    }
    if (content.length > MAX_CONTENT_CHARS) throw new AuthError('content is too large', 413);
    if (typeof body.language !== 'undefined' && body.language !== null &&
        (typeof body.language !== 'string' || body.language.length > 16)) {
      throw new AuthError('language must be at most 16 characters', 400);
    }
    const key = requiredText(idempotencyKey, 'Idempotency-Key', 128);
    if (!/^[A-Za-z0-9._:-]+$/.test(key)) throw new AuthError('Invalid Idempotency-Key', 400);

    const contentHash = hash(content);
    const pieces = splitText(content);
    const language = typeof body.language === 'string' ? body.language.trim() || null : null;
    const sourceKey = body.sourceKey === undefined || body.sourceKey === null
      ? null
      : requiredText(body.sourceKey, 'sourceKey', 80);
    if (sourceKey !== null && !/^[A-Za-z0-9._:-]+$/.test(sourceKey)) {
      throw new AuthError('sourceKey may contain only letters, numbers, dot, underscore, colon, and hyphen', 400);
    }
    const requestHash = hash(JSON.stringify({ title, content, language, sourceKey }));

    try {
      return await this.db.$transaction(async (tx) => {
      const existing = await tx.knowledgeIngestionJob.findUnique({
        where: { creatorId_idempotencyKey: { creatorId, idempotencyKey: key } },
        include: { source: { include: { records: { where: { contentHash }, take: 1 } } } },
      });
      if (existing) {
        const existingRecord = existing.source.records[0];
        if (existing.requestHash === requestHash && existingRecord) {
          return { source: existing.source, record: existingRecord, replayed: true };
        }
        throw new AuthError('Idempotency-Key has already been used for another request', 409);
      }

      const canonicalLocator = sourceKey === null ? null : `user-text:${sourceKey}`;
      let source = canonicalLocator === null
        ? null
        : await tx.knowledgeSource.findUnique({
            where: { creatorId_canonicalLocator: { creatorId, canonicalLocator } },
          });
      if (source && source.policyState !== 'APPROVED') {
        throw new AuthError('This knowledge source is paused or revoked', 409);
      }
      if (!source) {
        source = await tx.knowledgeSource.create({
          data: {
            creatorId,
            kind: 'USER_TEXT',
            displayName: title,
            canonicalLocator,
            trustClass: 'USER_SUPPLIED',
            policyState: 'APPROVED',
          },
        });
      }

      const latestRecord = sourceKey === null
        ? null
        : await tx.knowledgeRecord.findFirst({
            where: { creatorId, sourceId: source.id },
            orderBy: { version: 'desc' },
            include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
          });
      if (latestRecord && latestRecord.contentHash === contentHash) {
        await tx.knowledgeIngestionJob.create({
          data: {
            creator: { connect: { id: creatorId } },
            source: { connect: { id_creatorId: { id: source.id, creatorId } } },
            idempotencyKey: key,
            requestHash,
            status: 'INDEXED',
            attempts: 1,
            startedAt: new Date(),
            completedAt: new Date(),
          },
        });
        await tx.securityAuditLog.create({
          data: {
            creatorId,
            action: 'knowledge.record.deduplicate',
            outcome: 'success',
            metadata: { sourceId: source.id, recordId: latestRecord.id, contentHash },
          },
        });
        return { source, record: latestRecord, replayed: false, deduplicated: true };
      }

      if (latestRecord) {
        await tx.knowledgeRecord.updateMany({
          where: { creatorId, sourceId: source.id, freshnessState: 'CURRENT' },
          data: { freshnessState: 'SUPERSEDED' },
        });
      }
      const record = await tx.knowledgeRecord.create({
        data: {
          creator: { connect: { id: creatorId } },
          source: { connect: { id_creatorId: { id: source.id, creatorId } } },
          title,
          contentType: 'text/plain',
          language,
          contentHash,
          version: latestRecord ? latestRecord.version + 1 : 1,
          freshnessState: 'CURRENT',
          indexedAt: new Date(),
          chunks: {
            create: pieces.map((piece, chunkIndex) => ({
              creator: { connect: { id: creatorId } },
              chunkIndex,
              locator: `text:${chunkIndex}`,
              content: piece,
              contentHash: hash(piece),
            })),
          },
        },
        include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
      });
      await tx.knowledgeIngestionJob.create({
        data: {
          creator: { connect: { id: creatorId } },
          source: { connect: { id_creatorId: { id: source.id, creatorId } } },
          idempotencyKey: key,
          requestHash,
          status: 'INDEXED',
          attempts: 1,
          startedAt: new Date(),
          completedAt: new Date(),
        },
      });
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: latestRecord ? 'knowledge.record.supersede' : 'knowledge.record.create',
          outcome: 'success',
          metadata: {
            sourceId: source.id,
            recordId: record.id,
            previousRecordId: latestRecord?.id ?? null,
            version: record.version,
            chunkCount: pieces.length,
          },
        },
      });
      return { source, record, replayed: false, deduplicated: false };
      });
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      if (code === 'P2002') {
        const racedRequest = await this.db.knowledgeIngestionJob.findUnique({
          where: { creatorId_idempotencyKey: { creatorId, idempotencyKey: key } },
          include: { source: { include: { records: { where: { contentHash }, take: 1 } } } },
        });
        const racedRecord = racedRequest?.source.records[0];
        if (racedRequest) {
          if (racedRequest.requestHash === requestHash && racedRecord) {
            return { source: racedRequest.source, record: racedRecord, replayed: true };
          }
          throw new AuthError('Idempotency-Key has already been used for another request', 409);
        }
      }
      throw error;
    }
  }

  async listSources(creatorId: string, limit = 20) {
    const take = Number.isInteger(limit) ? Math.max(1, Math.min(50, limit)) : 20;
    return this.db.$transaction(async (tx) => {
      const sources = await tx.knowledgeSource.findMany({
        where: { creatorId },
        select: {
          id: true, kind: true, displayName: true, canonicalLocator: true,
          trustClass: true, policyState: true, lastCheckedAt: true, createdAt: true, updatedAt: true,
          _count: { select: { records: true, ingestionJobs: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take,
      });
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'knowledge.sources.list',
          outcome: 'success',
          metadata: { resultCount: sources.length, limit: take },
        },
      });
      return sources;
    });
  }

  async updateSourcePolicy(creatorId: string, sourceId: string, rawState: unknown) {
    const allowed = ['PENDING', 'APPROVED', 'PAUSED', 'REVOKED'] as const;
    if (typeof rawState !== 'string' || !allowed.includes(rawState as typeof allowed[number])) {
      throw new AuthError('policyState must be PENDING, APPROVED, PAUSED, or REVOKED', 400);
    }
    return this.db.$transaction(async (tx) => {
      const updated = await tx.knowledgeSource.updateMany({
        where: { id: sourceId, creatorId },
        data: { policyState: rawState as typeof allowed[number] },
      });
      if (updated.count !== 1) throw new AuthError('Knowledge source not found', 404);
      const source = await tx.knowledgeSource.findFirst({
        where: { id: sourceId, creatorId },
        select: {
          id: true, kind: true, displayName: true, canonicalLocator: true,
          trustClass: true, policyState: true, lastCheckedAt: true, updatedAt: true,
        },
      });
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'knowledge.source.policy.update',
          outcome: 'success',
          metadata: { sourceId, policyState: rawState },
        },
      });
      return source;
    });
  }

  async deleteSource(creatorId: string, sourceId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const deleted = await tx.knowledgeSource.deleteMany({ where: { id: sourceId, creatorId } });
      if (deleted.count !== 1) throw new AuthError('Knowledge source not found', 404);
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'knowledge.source.delete',
          outcome: 'success',
          metadata: { sourceId },
        },
      });
    });
  }

  async listRecords(creatorId: string, limit = 20) {
    const take = Number.isInteger(limit) ? Math.max(1, Math.min(50, limit)) : 20;
    return this.db.$transaction(async (tx) => {
      const records = await tx.knowledgeRecord.findMany({
        where: { creatorId, source: { creatorId, policyState: 'APPROVED' } },
        select: {
          id: true, sourceId: true, title: true, contentType: true, language: true,
          contentHash: true, version: true, freshnessState: true, retrievedAt: true,
          indexedAt: true, _count: { select: { chunks: true } },
        },
        orderBy: { retrievedAt: 'desc' },
        take,
      });
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'knowledge.records.list',
          outcome: 'success',
          metadata: { resultCount: records.length, limit: take },
        },
      });
      return records;
    });
  }

  async search(creatorId: string, rawQuery: unknown, rawLimit?: unknown) {
    const query = requiredText(rawQuery, 'q', MAX_QUERY_CHARS);
    const limit = rawLimit === undefined ? 5 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
      throw new AuthError(`limit must be an integer between 1 and ${MAX_RESULTS}`, 400);
    }

    const rows = await this.db.$queryRaw<SearchRow[]>`
      SELECT
        c."id",
        c."recordId",
        r."title",
        r."sourceId",
        r."version",
        r."freshnessState"::text AS "freshnessState",
        r."retrievedAt",
        c."locator",
        c."content",
        c."contentHash",
        s."trustClass"::text AS "trustClass",
        ts_rank(to_tsvector('simple', c."content"), plainto_tsquery('simple', ${query})) AS "rank"
      FROM "KnowledgeChunk" c
      INNER JOIN "KnowledgeRecord" r
        ON r."id" = c."recordId" AND r."creatorId" = c."creatorId"
      INNER JOIN "KnowledgeSource" s
        ON s."id" = r."sourceId" AND s."creatorId" = r."creatorId"
      WHERE c."creatorId" = ${creatorId}
        AND s."creatorId" = ${creatorId}
        AND s."policyState" = 'APPROVED'
        AND plainto_tsquery('simple', ${query}) @@ to_tsvector('simple', c."content")
      ORDER BY "rank" DESC, r."retrievedAt" DESC
      LIMIT ${limit}
    `;

    const references = await this.db.$transaction(async (tx) => {
      const created = [];
      for (const row of rows) {
        const reference = await tx.evidenceReference.create({
          data: {
            creator: { connect: { id: creatorId } },
            record: { connect: { id_creatorId: { id: row.recordId, creatorId } } },
            contentHash: row.contentHash,
            locator: row.locator,
            excerpt: row.content.slice(0, 500),
            trustClass: row.trustClass as 'USER_SUPPLIED' | 'INTERNAL' | 'EXTERNAL_UNVERIFIED',
          },
        });
        created.push(reference);
      }
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'knowledge.search',
          outcome: 'success',
          metadata: { resultCount: rows.length, queryHash: hash(query) },
        },
      });
      return created;
    });

    return {
      query,
      results: rows.map((row, index) => ({
        title: row.title,
        sourceId: row.sourceId,
        version: row.version,
        freshnessState: row.freshnessState,
        retrievedAt: row.retrievedAt,
        excerpt: row.content.slice(0, 500),
        locator: row.locator,
        trustClass: row.trustClass,
        rank: row.rank,
        evidenceReference: {
          id: references[index]!.id,
          recordId: row.recordId,
          contentHash: row.contentHash,
          locator: row.locator,
        },
      })),
    };
  }

  async deleteRecord(creatorId: string, recordId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const deleted = await tx.knowledgeRecord.deleteMany({ where: { id: recordId, creatorId } });
      if (deleted.count !== 1) throw new AuthError('Knowledge record not found', 404);
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'knowledge.record.delete',
          outcome: 'success',
          metadata: { recordId },
        },
      });
    });
  }
}
