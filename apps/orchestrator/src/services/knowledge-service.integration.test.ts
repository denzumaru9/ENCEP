import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { KnowledgeService } from './knowledge-service.js';

const databaseUrlAvailable = Boolean(process.env.DATABASE_URL);
const db = new PrismaClient();
const service = new KnowledgeService(db);
let creatorA: string;
let creatorB: string;
let creatorEmails: string[] = [];

describe.skipIf(!databaseUrlAvailable)('KnowledgeService PostgreSQL integration', () => {
  beforeEach(async () => {
    creatorEmails = [
      `knowledge-a-${randomUUID()}@example.test`,
      `knowledge-b-${randomUUID()}@example.test`,
    ];
    const [a, b] = await Promise.all([
      db.creator.create({ data: { email: creatorEmails[0]!, displayName: 'Knowledge A', passwordHash: 'test-only-hash' } }),
      db.creator.create({ data: { email: creatorEmails[1]!, displayName: 'Knowledge B', passwordHash: 'test-only-hash' } }),
    ]);
    creatorA = a.id;
    creatorB = b.id;
  });

  afterEach(async () => {
    if (creatorEmails.length) {
      await db.creator.deleteMany({ where: { email: { in: creatorEmails } } });
    }
    creatorEmails = [];
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('isolates full-text search and evidence references by Creator', async () => {
    await service.createTextRecord(creatorA, {
      title: 'Creator A research',
      content: 'Orchid telemetry indicates a stable blue-green deployment.',
    }, `integration-a-${randomUUID()}`);
    await service.createTextRecord(creatorB, {
      title: 'Creator B research',
      content: 'Marigold inventory records describe seasonal supply planning.',
    }, `integration-b-${randomUUID()}`);

    const results = await service.search(creatorA, 'Orchid telemetry');
    expect(results.results).toHaveLength(1);
    expect(results.results[0]!.title).toBe('Creator A research');
    expect(await db.evidenceReference.count({ where: { creatorId: creatorA } })).toBe(1);
    expect(await db.evidenceReference.count({ where: { creatorId: creatorB } })).toBe(0);
  });

  it('cascades record deletion to chunks and evidence while preserving other Creator data', async () => {
    const created = await service.createTextRecord(creatorA, {
      title: 'Deletion consistency',
      content: 'A distinctive cobalt database migration verifies dependent evidence cleanup.',
    }, `integration-delete-${randomUUID()}`);
    await service.search(creatorA, 'cobalt database migration');

    expect(await db.knowledgeChunk.count({ where: { creatorId: creatorA } })).toBeGreaterThan(0);
    expect(await db.evidenceReference.count({ where: { creatorId: creatorA } })).toBeGreaterThan(0);

    await service.deleteRecord(creatorA, created.record.id);

    expect(await db.knowledgeRecord.count({ where: { id: created.record.id, creatorId: creatorA } })).toBe(0);
    expect(await db.knowledgeChunk.count({ where: { recordId: created.record.id, creatorId: creatorA } })).toBe(0);
    expect(await db.evidenceReference.count({ where: { recordId: created.record.id, creatorId: creatorA } })).toBe(0);
    expect(await db.knowledgeRecord.count({ where: { creatorId: creatorB } })).toBe(0);
  });

  it('replays identical requests but rejects idempotency-key reuse with changed metadata', async () => {
    const key = `integration-idempotency-${randomUUID()}`;
    const input = {
      title: 'Stable request identity',
      content: 'The exact content remains unchanged for this idempotency test.',
    };
    const first = await service.createTextRecord(creatorA, input, key);
    const replay = await service.createTextRecord(creatorA, input, key);

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(replay.record.id).toBe(first.record.id);

    await expect(service.createTextRecord(creatorA, {
      ...input,
      title: 'Changed title',
    }, key)).rejects.toMatchObject({ statusCode: 409 });

    expect(await db.knowledgeIngestionJob.count({
      where: { creatorId: creatorA, idempotencyKey: key },
    })).toBe(1);
  });

  it('serializes concurrent identical ingestion requests under one idempotency key', async () => {
    const key = `integration-concurrent-${randomUUID()}`;
    const input = {
      title: 'Concurrent knowledge request',
      content: 'Concurrent submissions must create only one durable knowledge record.',
    };
    const results = await Promise.all([
      service.createTextRecord(creatorA, input, key),
      service.createTextRecord(creatorA, input, key),
    ]);

    expect(results.map((result) => result.record.id).every((id) => id === results[0]!.record.id)).toBe(true);
    expect(results.filter((result) => result.replayed)).toHaveLength(1);
    expect(await db.knowledgeSource.count({ where: { creatorId: creatorA, displayName: input.title } })).toBe(1);
    expect(await db.knowledgeRecord.count({ where: { creatorId: creatorA, title: input.title } })).toBe(1);
    expect(await db.knowledgeIngestionJob.count({ where: { creatorId: creatorA, idempotencyKey: key } })).toBe(1);
  });

  it('deduplicates identical content and supersedes older versions for a stable source', async () => {
    const sourceKey = `project-notes-${randomUUID()}`;
    const first = await service.createTextRecord(creatorA, {
      title: 'Project notes v1',
      content: 'A stable source contains the first approved research snapshot.',
      sourceKey,
    }, `integration-source-v1-${randomUUID()}`);

    const duplicate = await service.createTextRecord(creatorA, {
      title: 'Project notes duplicate',
      content: 'A stable source contains the first approved research snapshot.',
      sourceKey,
    }, `integration-source-duplicate-${randomUUID()}`);
    expect(duplicate.deduplicated).toBe(true);
    expect(duplicate.record.id).toBe(first.record.id);
    expect(await db.knowledgeRecord.count({ where: { sourceId: first.source.id, creatorId: creatorA } })).toBe(1);

    const second = await service.createTextRecord(creatorA, {
      title: 'Project notes v2',
      content: 'A stable source contains a newer approved research snapshot.',
      sourceKey,
    }, `integration-source-v2-${randomUUID()}`);
    expect(second.record.version).toBe(2);
    expect(second.record.freshnessState).toBe('CURRENT');
    expect(await db.knowledgeRecord.findUnique({ where: { id: first.record.id } }))
      .toMatchObject({ freshnessState: 'SUPERSEDED', version: 1 });
    expect(await db.knowledgeRecord.count({ where: { sourceId: first.source.id, creatorId: creatorA } })).toBe(2);

    const historicalEvidence = await service.search(creatorA, 'first approved research');
    const currentEvidence = await service.search(creatorA, 'newer approved research');
    expect(historicalEvidence.results[0]).toMatchObject({ version: 1, freshnessState: 'SUPERSEDED' });
    expect(currentEvidence.results[0]).toMatchObject({ version: 2, freshnessState: 'CURRENT' });
  });

  it('blocks ingestion when a stable source has been paused', async () => {
    const sourceKey = `paused-source-${randomUUID()}`;
    const first = await service.createTextRecord(creatorA, {
      title: 'Policy test',
      content: 'This source will be paused before another version is submitted.',
      sourceKey,
    }, `integration-policy-first-${randomUUID()}`);
    await service.updateSourcePolicy(creatorA, first.source.id, 'PAUSED');

    await expect(service.createTextRecord(creatorA, {
      title: 'Policy test update',
      content: 'This update must not enter a paused source.',
      sourceKey,
    }, `integration-policy-second-${randomUUID()}`)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('deletes a source and cascades to records, chunks, evidence, and ingestion jobs', async () => {
    const created = await service.createTextRecord(creatorA, {
      title: 'Source deletion',
      content: 'A source deletion removes all dependent normalized knowledge and evidence.',
      sourceKey: `delete-source-${randomUUID()}`,
    }, `integration-source-delete-${randomUUID()}`);
    await service.search(creatorA, 'normalized knowledge evidence');

    expect(await db.knowledgeChunk.count({ where: { recordId: created.record.id, creatorId: creatorA } })).toBeGreaterThan(0);
    expect(await db.evidenceReference.count({ where: { recordId: created.record.id, creatorId: creatorA } })).toBeGreaterThan(0);
    expect(await db.knowledgeIngestionJob.count({ where: { sourceId: created.source.id, creatorId: creatorA } })).toBe(1);

    await service.deleteSource(creatorA, created.source.id);

    expect(await db.knowledgeSource.count({ where: { id: created.source.id, creatorId: creatorA } })).toBe(0);
    expect(await db.knowledgeRecord.count({ where: { sourceId: created.source.id, creatorId: creatorA } })).toBe(0);
    expect(await db.knowledgeChunk.count({ where: { recordId: created.record.id, creatorId: creatorA } })).toBe(0);
    expect(await db.evidenceReference.count({ where: { recordId: created.record.id, creatorId: creatorA } })).toBe(0);
    expect(await db.knowledgeIngestionJob.count({ where: { sourceId: created.source.id, creatorId: creatorA } })).toBe(0);
  });

  it('does not allow one Creator to delete another Creator record', async () => {
    const created = await service.createTextRecord(creatorB, {
      title: 'Private Creator B record',
      content: 'This record belongs exclusively to its authenticated Creator.',
    }, `integration-owner-${randomUUID()}`);

    await expect(service.deleteRecord(creatorA, created.record.id))
      .rejects.toBeInstanceOf(AuthError);
    expect(await db.knowledgeRecord.count({
      where: { id: created.record.id, creatorId: creatorB },
    })).toBe(1);
  });
});
