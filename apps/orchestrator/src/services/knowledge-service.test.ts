import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { KnowledgeService } from './knowledge-service.js';

function contentHash(content: string) {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function requestHash(title: string, content: string, language: string | null = null, sourceKey: string | null = null) {
  return createHash('sha256').update(JSON.stringify({ title, content, language, sourceKey }), 'utf8').digest('hex');
}

function database() {
  let evidenceSequence = 0;
  const db: any = {
    knowledgeSource: {
      create: vi.fn().mockResolvedValue({ id: 'source-a', creatorId: 'creator-a', policyState: 'APPROVED' }),
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    knowledgeRecord: {
      create: vi.fn().mockImplementation(async ({ data }: any) => ({
        id: 'record-a', creatorId: data.creatorId, sourceId: data.sourceId,
        title: data.title, version: data.version, contentHash: data.contentHash,
        freshnessState: data.freshnessState, chunks: data.chunks.create,
      })),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    knowledgeIngestionJob: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'job-a' }),
    },
    evidenceReference: {
      create: vi.fn().mockImplementation(async ({ data }: any) => ({ id: `evidence-${++evidenceSequence}`, ...data })),
    },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  db.$transaction = vi.fn(async (operation: (tx: any) => Promise<unknown>) => operation(db));
  return db;
}

describe('KnowledgeService Creator boundaries', () => {
  it('stores text as bounded chunks under the authenticated Creator and audits the mutation', async () => {
    const db = database();
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.createTextRecord('creator-a', {
      title: 'Project notes',
      content: 'A useful note about product research.',
      language: 'en',
    }, 'request-001');

    expect(result.replayed).toBe(false);
    expect(db.knowledgeSource.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        creatorId: 'creator-a',
        kind: 'USER_TEXT',
        trustClass: 'USER_SUPPLIED',
        policyState: 'APPROVED',
      }),
    });
    expect(db.knowledgeRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        creator: { connect: { id: 'creator-a' } },
        source: { connect: { id_creatorId: { id: 'source-a', creatorId: 'creator-a' } } },
        chunks: { create: [expect.objectContaining({
          creator: { connect: { id: 'creator-a' } }, chunkIndex: 0,
        })] },
      }),
      include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
    });
    expect(db.knowledgeIngestionJob.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        creator: { connect: { id: 'creator-a' } },
        source: { connect: { id_creatorId: { id: 'source-a', creatorId: 'creator-a' } } },
        idempotencyKey: 'request-001', status: 'INDEXED',
      }),
    });
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'knowledge.record.create', outcome: 'success' }),
    });
  });

  it('rejects unknown fields and oversized text before writing', async () => {
    const db = database();
    const service = new KnowledgeService(db as unknown as PrismaClient);
    await expect(service.createTextRecord('creator-a', {
      title: 'Notes', content: 'Text', creatorId: 'creator-b',
    }, 'request-002')).rejects.toBeInstanceOf(AuthError);
    await expect(service.createTextRecord('creator-a', {
      title: 'Notes', content: 'x'.repeat(12_001),
    }, 'request-003')).rejects.toBeInstanceOf(AuthError);
    await expect(service.createTextRecord('creator-a', {
      title: 'Notes', content: 'Please store this API key: sk-proj-123456789012345678901234',
    }, 'request-004')).rejects.toBeInstanceOf(AuthError);
    expect(db.knowledgeSource.create).not.toHaveBeenCalled();
  });

  it('replays the same idempotent request without creating duplicate sources', async () => {
    const db = database();
    db.knowledgeIngestionJob.findUnique.mockResolvedValue({
      requestHash: requestHash('Existing', 'same content'),
      source: { id: 'source-a', records: [{ id: 'record-a', title: 'Existing' }] },
    });
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.createTextRecord('creator-a', {
      title: 'Existing', content: 'same content',
    }, 'request-repeat');
    expect(result.replayed).toBe(true);
    expect(db.knowledgeSource.create).not.toHaveBeenCalled();
    expect(db.knowledgeRecord.create).not.toHaveBeenCalled();
  });

  it('rejects reusing an idempotency key for different content', async () => {
    const db = database();
    db.knowledgeIngestionJob.findUnique.mockResolvedValue({
      requestHash: requestHash('Existing', 'same content'),
      source: { id: 'source-a', records: [{ id: 'record-a', title: 'Existing' }] },
    });
    const service = new KnowledgeService(db as unknown as PrismaClient);
    await expect(service.createTextRecord('creator-a', {
      title: 'Different', content: 'same content',
    }, 'request-repeat')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('recovers a concurrent idempotency uniqueness race as a replay', async () => {
    const db = database();
    const expectedHash = requestHash('Concurrent request', 'same concurrent content');
    db.$transaction.mockRejectedValueOnce(Object.assign(new Error('Unique constraint'), { code: 'P2002' }));
    db.knowledgeIngestionJob.findUnique.mockResolvedValueOnce({
        requestHash: expectedHash,
        source: { id: 'source-a', records: [{ id: 'record-a', title: 'Concurrent request' }] },
      });
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.createTextRecord('creator-a', {
      title: 'Concurrent request',
      content: 'same concurrent content',
    }, 'request-concurrent');

    expect(result.replayed).toBe(true);
    expect(result.record.id).toBe('record-a');
    expect(db.knowledgeSource.create).not.toHaveBeenCalled();
  });

  it('deduplicates repeated content under a stable source key', async () => {
    const db = database();
    db.knowledgeSource.findUnique.mockResolvedValue({
      id: 'source-a', creatorId: 'creator-a', policyState: 'APPROVED',
    });
    db.knowledgeRecord.findFirst.mockResolvedValue({
      id: 'record-existing',
      version: 1,
      contentHash: contentHash('same source content'),
      chunks: [],
    });
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.createTextRecord('creator-a', {
      title: 'Source notes', content: 'same source content', sourceKey: 'project-notes',
    }, 'request-deduplicate');

    expect(result.deduplicated).toBe(true);
    expect(result.record.id).toBe('record-existing');
    expect(db.knowledgeRecord.create).not.toHaveBeenCalled();
    expect(db.knowledgeIngestionJob.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ requestHash: requestHash('Source notes', 'same source content', null, 'project-notes') }),
    });
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'knowledge.record.deduplicate' }),
    });
  });

  it('supersedes the previous version when stable source content changes', async () => {
    const db = database();
    db.knowledgeSource.findUnique.mockResolvedValue({
      id: 'source-a', creatorId: 'creator-a', policyState: 'APPROVED',
    });
    db.knowledgeRecord.findFirst.mockResolvedValue({
      id: 'record-v1', version: 1, contentHash: contentHash('old version'), chunks: [],
    });
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.createTextRecord('creator-a', {
      title: 'Updated notes', content: 'new version', sourceKey: 'project-notes',
    }, 'request-version-2');

    expect(result.record.version).toBe(2);
    expect(result.record.freshnessState).toBe('CURRENT');
    expect(db.knowledgeRecord.updateMany).toHaveBeenCalledWith({
      where: { creatorId: 'creator-a', sourceId: 'source-a', freshnessState: 'CURRENT' },
      data: { freshnessState: 'SUPERSEDED' },
    });
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'knowledge.record.supersede',
        metadata: expect.objectContaining({ previousRecordId: 'record-v1', version: 2 }),
      }),
    });
  });

  it('does not ingest into a paused or revoked source', async () => {
    const db = database();
    db.knowledgeSource.findUnique.mockResolvedValue({
      id: 'source-a', creatorId: 'creator-a', policyState: 'PAUSED',
    });
    const service = new KnowledgeService(db as unknown as PrismaClient);
    await expect(service.createTextRecord('creator-a', {
      title: 'Notes', content: 'new source text', sourceKey: 'project-notes',
    }, 'request-paused')).rejects.toMatchObject({ statusCode: 409 });
    expect(db.knowledgeRecord.create).not.toHaveBeenCalled();
    expect(db.knowledgeIngestionJob.create).not.toHaveBeenCalled();
  });

  it('searches only within the authenticated Creator and records evidence references', async () => {
    const db = database();
    db.$queryRaw.mockResolvedValue([{
      id: 'chunk-a', recordId: 'record-a', title: 'Notes', sourceId: 'source-a',
      version: 2, freshnessState: 'CURRENT', retrievedAt: new Date('2026-12-11T00:00:00.000Z'), locator: 'text:0',
      content: 'Evidence about the requested topic.', contentHash: 'hash-a',
      trustClass: 'USER_SUPPLIED', rank: 0.5,
    }]);
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.search('creator-a', 'requested topic', 3);
    expect(db.$queryRaw).toHaveBeenCalledOnce();
    const queryTemplate = db.$queryRaw.mock.calls[0]!;
    expect(queryTemplate).toBeDefined();
    expect(queryTemplate).toContain('creator-a');
    expect(queryTemplate).toContain('requested topic');
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({ sourceId: 'source-a', version: 2, freshnessState: 'CURRENT' });
    expect(result.results[0]!.evidenceReference).toMatchObject({
      id: 'evidence-1', recordId: 'record-a', locator: 'text:0',
    });
    expect(db.evidenceReference.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        creator: { connect: { id: 'creator-a' } },
        record: { connect: { id_creatorId: { id: 'record-a', creatorId: 'creator-a' } } },
        trustClass: 'USER_SUPPLIED',
      }),
    });
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'knowledge.search' }),
    });
  });

  it('does not disclose or delete records outside the authenticated Creator', async () => {
    const db = database();
    const service = new KnowledgeService(db as unknown as PrismaClient);
    await expect(service.deleteRecord('creator-a', 'record-owned-by-b')).rejects.toBeInstanceOf(AuthError);
    expect(db.knowledgeRecord.deleteMany).toHaveBeenCalledWith({
      where: { id: 'record-owned-by-b', creatorId: 'creator-a' },
    });
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('audits an empty search without creating evidence references', async () => {
    const db = database();
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.search('creator-a', 'no matching evidence');
    expect(result).toEqual({ query: 'no matching evidence', results: [] });
    expect(db.evidenceReference.create).not.toHaveBeenCalled();
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        creatorId: 'creator-a',
        action: 'knowledge.search',
        outcome: 'success',
        metadata: expect.objectContaining({ resultCount: 0 }),
      }),
    });
  });

  it('audits Creator-scoped knowledge listing', async () => {
    const db = database();
    db.knowledgeRecord.findMany.mockResolvedValue([{ id: 'record-a' }]);
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.listRecords('creator-a', 5);
    expect(result).toEqual([{ id: 'record-a' }]);
    expect(db.knowledgeRecord.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { creatorId: 'creator-a', source: { creatorId: 'creator-a', policyState: 'APPROVED' } },
      take: 5,
    }));
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        creatorId: 'creator-a',
        action: 'knowledge.records.list',
        outcome: 'success',
      }),
    });
  });

  it('lists only Creator-owned knowledge sources and audits the listing', async () => {
    const db = database();
    db.knowledgeSource.findMany.mockResolvedValue([{ id: 'source-a', creatorId: 'creator-a' }]);
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.listSources('creator-a', 7);

    expect(result).toEqual([{ id: 'source-a', creatorId: 'creator-a' }]);
    expect(db.knowledgeSource.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { creatorId: 'creator-a' },
      take: 7,
    }));
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'knowledge.sources.list' }),
    });
  });

  it('updates source policy only within the authenticated Creator and audits it', async () => {
    const db = database();
    db.knowledgeSource.updateMany.mockResolvedValue({ count: 1 });
    db.knowledgeSource.findFirst.mockResolvedValue({
      id: 'source-a', policyState: 'PAUSED',
    });
    const service = new KnowledgeService(db as unknown as PrismaClient);
    const result = await service.updateSourcePolicy('creator-a', 'source-a', 'PAUSED');

    expect(result).toMatchObject({ id: 'source-a', policyState: 'PAUSED' });
    expect(db.knowledgeSource.updateMany).toHaveBeenCalledWith({
      where: { id: 'source-a', creatorId: 'creator-a' },
      data: { policyState: 'PAUSED' },
    });
    expect(db.securityAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'knowledge.source.policy.update' }),
    });
  });

  it('does not delete another Creator knowledge source', async () => {
    const db = database();
    const service = new KnowledgeService(db as unknown as PrismaClient);
    await expect(service.deleteSource('creator-a', 'source-owned-by-b')).rejects.toBeInstanceOf(AuthError);
    expect(db.knowledgeSource.deleteMany).toHaveBeenCalledWith({
      where: { id: 'source-owned-by-b', creatorId: 'creator-a' },
    });
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('rejects invalid search bounds and empty search text', async () => {
    const db = database();
    const service = new KnowledgeService(db as unknown as PrismaClient);
    await expect(service.search('creator-a', '', 5)).rejects.toBeInstanceOf(AuthError);
    await expect(service.search('creator-a', 'topic', 11)).rejects.toBeInstanceOf(AuthError);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});
