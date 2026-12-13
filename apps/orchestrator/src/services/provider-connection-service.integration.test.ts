import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { ProviderConnectionService } from './provider-connection-service.js';

const databaseUrlAvailable = Boolean(process.env.DATABASE_URL);
const db = new PrismaClient();
const service = new ProviderConnectionService(db);
let creatorA = '';
let creatorB = '';
let emails: string[] = [];

describe.skipIf(!databaseUrlAvailable)('ProviderConnectionService PostgreSQL integration', () => {
  beforeEach(async () => {
    emails = [
      `provider-a-${randomUUID()}@example.test`,
      `provider-b-${randomUUID()}@example.test`,
    ];
    const [a, b] = await Promise.all([
      db.creator.create({ data: { email: emails[0]!, displayName: 'Provider A', passwordHash: 'test-only-hash' } }),
      db.creator.create({ data: { email: emails[1]!, displayName: 'Provider B', passwordHash: 'test-only-hash' } }),
    ]);
    creatorA = a.id;
    creatorB = b.id;
  });

  afterEach(async () => {
    if (emails.length) await db.creator.deleteMany({ where: { email: { in: emails } } });
    emails = [];
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('creates Creator-owned metadata and writes an audit event in the same transaction', async () => {
    const connection = await service.create(creatorA, {
      providerId: 'github',
      accountLabel: 'Main workspace',
      grantedScopes: ['repositories:read'],
    });
    expect(connection).toMatchObject({
      providerId: 'github',
      accountLabel: 'Main workspace',
      grantedScopes: ['repositories:read'],
      status: 'PENDING',
      revokedAt: null,
    });
    expect(await db.providerConnection.count({ where: { id: connection.id, creatorId: creatorA } })).toBe(1);
    expect(await db.securityAuditLog.count({
      where: { creatorId: creatorA, action: 'provider_connection.create', metadata: { path: ['connectionId'], equals: connection.id } },
    })).toBe(1);
  });

  it('rejects secret fields, unknown fields, malformed scopes, and duplicate scopes', async () => {
    await expect(service.create(creatorA, {
      providerId: 'github', accountLabel: 'Secret attempt', grantedScopes: [],
      accessToken: 'must-not-be-stored',
    })).rejects.toBeInstanceOf(AuthError);
    await expect(service.create(creatorA, {
      providerId: 'github', accountLabel: 'Malformed scope', grantedScopes: ['repositories:read all'],
    })).rejects.toBeInstanceOf(AuthError);
    await expect(service.create(creatorA, {
      providerId: 'github', accountLabel: 'Duplicate scope', grantedScopes: ['repositories:read', 'repositories:read'],
    })).rejects.toBeInstanceOf(AuthError);
  });

  it('enforces per-Creator uniqueness for provider and account label', async () => {
    const input = { providerId: 'github', accountLabel: 'Primary', grantedScopes: [] };
    await service.create(creatorA, input);
    await expect(service.create(creatorA, input)).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.create(creatorB, input)).resolves.toMatchObject({ status: 'PENDING' });
  });

  it('isolates listing and rejects cross-Creator transitions', async () => {
    const connection = await service.create(creatorB, {
      providerId: 'github', accountLabel: 'Private B', grantedScopes: [],
    });
    expect(await service.list(creatorA)).toHaveLength(0);
    expect(await service.list(creatorB)).toHaveLength(1);
    await expect(service.revoke(creatorA, connection.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(await db.providerConnection.findFirst({ where: { id: connection.id, creatorId: creatorB } }))
      .toMatchObject({ status: 'PENDING', revokedAt: null });
  });

  it('supports pause, reconnect, immediate revocation, and terminal revocation', async () => {
    const connection = await service.create(creatorA, {
      providerId: 'github', accountLabel: 'Lifecycle', grantedScopes: ['repositories:read'],
    });
    await service.transition(creatorA, connection.id, 'connected');
    await service.transition(creatorA, connection.id, 'paused');
    await service.transition(creatorA, connection.id, 'connected');
    const revoked = await service.revoke(creatorA, connection.id);
    expect(revoked).toMatchObject({ status: 'REVOKED' });
    expect(revoked?.revokedAt).toBeInstanceOf(Date);
    await expect(service.transition(creatorA, connection.id, 'connected'))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(await db.securityAuditLog.count({
      where: { creatorId: creatorA, action: 'provider_connection.revoke' },
    })).toBe(1);
  });

  it('cascades connection metadata when its Creator is deleted', async () => {
    const connection = await service.create(creatorA, {
      providerId: 'github', accountLabel: 'Cascade', grantedScopes: [],
    });
    await db.creator.delete({ where: { id: creatorA } });
    expect(await db.providerConnection.count({ where: { id: connection.id } })).toBe(0);
    // The test cleanup is still responsible for the second Creator only.
    emails = [emails[1]!];
  });
});
