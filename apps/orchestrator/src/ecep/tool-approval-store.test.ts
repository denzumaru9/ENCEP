import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { PrismaToolApprovalVerifier } from './tool-approval-store.js';

describe('PrismaToolApprovalVerifier', () => {
  it('atomically consumes an exact owner- and scope-bound approval once', async () => {
    const updateMany = vi.fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const prisma = { toolExecutionApproval: { updateMany } } as unknown as PrismaClient;
    const now = new Date('2026-12-14T12:00:00Z');
    const verifier = new PrismaToolApprovalVerifier(prisma, () => now);
    const approval = { id: 'approval-1', scope: 'tool:workspace.inspect:workspace:project-1', expiresAt: new Date('2026-12-14T12:05:00Z') };

    await expect(verifier.verify(approval, approval.scope, 'owner-1')).resolves.toBe(true);
    await expect(verifier.verify(approval, approval.scope, 'owner-1')).resolves.toBe(false);
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'approval-1',
        ownerIdentityId: 'owner-1',
        scope: approval.scope,
        expiresAt: { gt: now },
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
  });

  it('rejects blank, expired, and malformed approvals without touching storage', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = { toolExecutionApproval: { updateMany } } as unknown as PrismaClient;
    const now = new Date('2026-12-14T12:00:00Z');
    const verifier = new PrismaToolApprovalVerifier(prisma, () => now);

    await expect(verifier.verify({ id: ' ', scope: 'scope', expiresAt: new Date('2026-12-14T12:05:00Z') }, 'scope', 'owner-1')).resolves.toBe(false);
    await expect(verifier.verify({ id: 'approval', scope: 'scope', expiresAt: new Date('2026-12-14T11:59:00Z') }, 'scope', 'owner-1')).resolves.toBe(false);
    await expect(verifier.verify({ id: 'approval', scope: 'scope', expiresAt: new Date(Number.NaN) }, 'scope', 'owner-1')).resolves.toBe(false);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('rejects mismatched owner or scope when the database does not match', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const prisma = { toolExecutionApproval: { updateMany } } as unknown as PrismaClient;
    const verifier = new PrismaToolApprovalVerifier(prisma, () => new Date('2026-12-14T12:00:00Z'));
    const approval = { id: 'approval-1', scope: 'tool:a:workspace:p', expiresAt: new Date('2026-12-14T12:05:00Z') };

    await expect(verifier.verify(approval, 'tool:b:workspace:p', 'owner-1')).resolves.toBe(false);
    await expect(verifier.verify(approval, approval.scope, 'owner-2')).resolves.toBe(false);
  });
});
