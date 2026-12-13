import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { ProviderConnectionService } from './provider-connection-service.js';
import { ProviderInvocationApprovalService } from './provider-invocation-approval-service.js';

const databaseUrlAvailable = Boolean(process.env.DATABASE_URL);
const db = new PrismaClient();
const connections = new ProviderConnectionService(db);
const approvals = new ProviderInvocationApprovalService(db);
let creatorA = '';
let creatorB = '';
let emails: string[] = [];
const capabilityId = 'github.repository-metadata.read';
const requestHash = 'a'.repeat(64);

describe.skipIf(!databaseUrlAvailable)('ProviderInvocationApprovalService PostgreSQL integration', () => {
  beforeEach(async () => {
    emails = [
      `approval-a-${randomUUID()}@example.test`,
      `approval-b-${randomUUID()}@example.test`,
    ];
    const [a, b] = await Promise.all([
      db.creator.create({ data: { email: emails[0]!, displayName: 'Approval A', passwordHash: 'test-only-hash' } }),
      db.creator.create({ data: { email: emails[1]!, displayName: 'Approval B', passwordHash: 'test-only-hash' } }),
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

  async function connectedConnection(creatorId: string) {
    const connection = await connections.create(creatorId, {
      providerId: 'github', accountLabel: `Approval ${randomUUID()}`, grantedScopes: ['repositories:read'],
    });
    await connections.transition(creatorId, connection.id, 'connected');
    return connection;
  }

  it('stores only a token hash and binds approval to one Creator, connection, capability, and request', async () => {
    const connection = await connectedConnection(creatorA);
    const approval = await approvals.create(creatorA, connection.id, capabilityId, requestHash);
    const stored = await db.providerInvocationApproval.findUnique({ where: { id: approval.approvalId } });
    expect(stored?.tokenHash).not.toBe(approval.approvalToken);
    expect(stored?.tokenHash).toHaveLength(64);
    expect(stored).toMatchObject({ creatorId: creatorA, connectionId: connection.id, capabilityId, requestHash, consumedAt: null });
    expect(await db.securityAuditLog.count({
      where: { creatorId: creatorA, action: 'provider_invocation_approval.create' },
    })).toBe(1);
  });

  it('consumes an approval exactly once and audits successful consumption', async () => {
    const connection = await connectedConnection(creatorA);
    const approval = await approvals.create(creatorA, connection.id, capabilityId, requestHash);
    await expect(approvals.consume(creatorA, connection.id, capabilityId, requestHash, 'x'.repeat(43)))
      .rejects.toMatchObject({ statusCode: 409 });
    await expect(approvals.consume(creatorA, connection.id, capabilityId, requestHash, approval.approvalToken))
      .resolves.toEqual({ approved: true });
    await expect(approvals.consume(creatorA, connection.id, capabilityId, requestHash, approval.approvalToken))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(await db.securityAuditLog.count({
      where: { creatorId: creatorA, action: 'provider_invocation_approval.consume' },
    })).toBe(1);
  });

  it('allows only one winner when the same approval is consumed concurrently', async () => {
    const connection = await connectedConnection(creatorA);
    const approval = await approvals.create(creatorA, connection.id, capabilityId, requestHash);
    const results = await Promise.allSettled([
      approvals.consume(creatorA, connection.id, capabilityId, requestHash, approval.approvalToken),
      approvals.consume(creatorA, connection.id, capabilityId, requestHash, approval.approvalToken),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await db.providerInvocationApproval.count({
      where: { id: approval.approvalId, consumedAt: { not: null } },
    })).toBe(1);
  });

  it('rejects cross-Creator, connection, capability, and request substitution', async () => {
    const connectionA = await connectedConnection(creatorA);
    const connectionB = await connectedConnection(creatorB);
    const approval = await approvals.create(creatorA, connectionA.id, capabilityId, requestHash);
    await expect(approvals.consume(creatorB, connectionA.id, capabilityId, requestHash, approval.approvalToken))
      .rejects.toBeInstanceOf(AuthError);
    // A connection owned by another Creator is deliberately indistinguishable from missing.
    await expect(approvals.consume(creatorA, connectionB.id, capabilityId, requestHash, approval.approvalToken))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(approvals.consume(creatorA, connectionA.id, 'github.repository-metadata.other', requestHash, approval.approvalToken))
      .rejects.toMatchObject({ statusCode: 409 });
    await expect(approvals.consume(creatorA, connectionA.id, capabilityId, 'b'.repeat(64), approval.approvalToken))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  it('rejects expired approvals and approvals after the connection is paused', async () => {
    const connection = await connectedConnection(creatorA);
    const now = new Date('2026-12-11T12:00:00.000Z');
    const expired = await approvals.create(
      creatorA, connection.id, capabilityId, requestHash,
      new Date(now.getTime() + 30_000), now,
    );
    await expect(approvals.consume(
      creatorA, connection.id, capabilityId, requestHash, expired.approvalToken,
      new Date(now.getTime() + 30_000),
    )).rejects.toMatchObject({ statusCode: 409 });

    const pending = await approvals.create(creatorA, connection.id, capabilityId, requestHash);
    await connections.transition(creatorA, connection.id, 'paused');
    await expect(approvals.consume(creatorA, connection.id, capabilityId, requestHash, pending.approvalToken))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects approvals after their connection is revoked or expired', async () => {
    const revokedConnection = await connectedConnection(creatorA);
    const revokedApproval = await approvals.create(creatorA, revokedConnection.id, capabilityId, requestHash);
    await connections.revoke(creatorA, revokedConnection.id);
    await expect(approvals.consume(
      creatorA, revokedConnection.id, capabilityId, requestHash, revokedApproval.approvalToken,
    )).rejects.toMatchObject({ statusCode: 404 });

    const expiredConnection = await connectedConnection(creatorA);
    const expiredApproval = await approvals.create(creatorA, expiredConnection.id, capabilityId, requestHash);
    await connections.transition(creatorA, expiredConnection.id, 'expired');
    await expect(approvals.consume(
      creatorA, expiredConnection.id, capabilityId, requestHash, expiredApproval.approvalToken,
    )).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects invalid bindings and expiry windows', async () => {
    const connection = await connectedConnection(creatorA);
    await expect(approvals.create(creatorA, connection.id, 'bad-capability', requestHash))
      .rejects.toBeInstanceOf(AuthError);
    await expect(approvals.create(creatorA, connection.id, 'slack.repository.read', requestHash))
      .rejects.toBeInstanceOf(AuthError);
    await expect(approvals.create(creatorA, connection.id, capabilityId, 'not-a-hash'))
      .rejects.toBeInstanceOf(AuthError);
    await expect(approvals.create(
      creatorA, connection.id, capabilityId, requestHash,
      new Date(Date.now() + 5_000),
    )).rejects.toBeInstanceOf(AuthError);
  });
});
