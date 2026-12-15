import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { ToolRegistry } from './tool-registry.js';
import { ToolAuthorizationManager, type VerifiedToolOwnerPrincipal } from './tool-authorization-manager.js';
import { z } from 'zod';

const now = new Date('2026-12-14T12:00:00Z');
const owner: VerifiedToolOwnerPrincipal = {
  actorId: 'owner-1',
  actorKind: 'project_owner',
  sessionId: 'session-1',
};

function setup(options: { grantCapabilities?: string[]; revokeCount?: number } = {}) {
  const tx = {
    ownerIdentity: { findUnique: vi.fn().mockResolvedValue({ status: 'active', providerUserId: '12345' }) },
    ownerSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    project: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) },
    toolWorkspaceGrant: {
      upsert: vi.fn().mockResolvedValue({ id: 'grant-1' }),
      updateMany: vi.fn().mockResolvedValue({ count: options.revokeCount ?? 1 }),
      findUnique: vi.fn().mockResolvedValue({
        capabilities: options.grantCapabilities ?? ['process.execute'],
        expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        revokedAt: null,
        project: { status: 'ACTIVE' },
      }),
    },
    toolExecutionApproval: {
      create: vi.fn(async ({ data }: { data: { id: string; scope: string; expiresAt: Date } }) => ({
        id: data.id, scope: data.scope, expiresAt: data.expiresAt,
      })),
    },
    ownerAuthAudit: { create: vi.fn().mockResolvedValue({ id: 'audit-1' }) },
  };
  const transaction = vi.fn(async (callback: (value: typeof tx) => unknown) => callback(tx));
  const prisma = { $transaction: transaction } as unknown as PrismaClient;
  const registry = new ToolRegistry();
  registry.register({
    id: 'process.run', version: 1, description: 'Run an approved process',
    runtimes: ['cloud'], requiredCapabilities: ['process.execute'],
    risk: 'execute', approvalRequired: false, timeoutCeilingMs: 10_000,
    inputSchema: z.object({ command: z.string() }).strict(),
  });
  registry.register({
    id: 'workspace.inspect', version: 1, description: 'Inspect workspace',
    runtimes: ['cloud'], requiredCapabilities: ['filesystem.read'],
    risk: 'read', approvalRequired: false, timeoutCeilingMs: 10_000,
    inputSchema: z.object({ path: z.string() }).strict(),
  });
  const manager = new ToolAuthorizationManager(prisma, registry, () => now, () => 'approval-1');
  return { manager, tx, transaction };
}

describe('ToolAuthorizationManager', () => {
  it('requires a verified owner session and a recent active step-up before mutation', async () => {
    const missing = setup();
    await expect(missing.manager.grantWorkspace(null, {
      workspaceId: 'project-1', capabilities: ['process.execute'],
      expiresAt: new Date(now.getTime() + 60_000),
    })).rejects.toThrow(/verified project-owner session/);
    await expect(missing.manager.issueApproval(null, 'project-1', 'process.run'))
      .rejects.toThrow(/verified project-owner session/);
    expect(missing.transaction).not.toHaveBeenCalled();

    const stale = setup();
    stale.tx.ownerSession.updateMany.mockResolvedValue({ count: 0 });
    await expect(stale.manager.grantWorkspace(owner, {
      workspaceId: 'project-1', capabilities: ['process.execute'],
      expiresAt: new Date(now.getTime() + 60_000),
    })).rejects.toThrow(/recent verified owner step-up/);
    expect(stale.tx.toolWorkspaceGrant.upsert).not.toHaveBeenCalled();
  });

  it('creates only bounded, non-empty capability grants for active owner and workspace', async () => {
    const { manager, tx } = setup();
    await manager.grantWorkspace(owner, {
      workspaceId: 'project-1',
      capabilities: ['process.execute', 'process.execute'],
      expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    });
    expect(tx.toolWorkspaceGrant.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerIdentityId_projectId: { ownerIdentityId: 'owner-1', projectId: 'project-1' } },
      create: expect.objectContaining({ capabilities: ['process.execute'] }),
      update: expect.objectContaining({ revokedAt: null }),
    }));
    expect(tx.ownerAuthAudit.create).toHaveBeenCalledOnce();
  });

  it('rejects empty, unsupported, and excessively long grants before database writes', async () => {
    const { manager, tx } = setup();
    const base = { workspaceId: 'project-1', expiresAt: new Date(now.getTime() + 60_000) };
    await expect(manager.grantWorkspace(owner, { ...base, capabilities: [] })).rejects.toThrow(/supported capabilities/);
    await expect(manager.grantWorkspace(owner, { ...base, capabilities: ['process.root'] })).rejects.toThrow(/supported capabilities/);
    await expect(manager.grantWorkspace(owner, {
      ...base, capabilities: ['process.execute'],
      expiresAt: new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000),
    })).rejects.toThrow(/30 days/);
    expect(tx.toolWorkspaceGrant.upsert).not.toHaveBeenCalled();
  });

  it('revokes only the current owner workspace grant and records the action', async () => {
    const { manager, tx } = setup({ revokeCount: 1 });
    await expect(manager.revokeWorkspace(owner, 'project-1')).resolves.toBe(true);
    expect(tx.toolWorkspaceGrant.updateMany).toHaveBeenCalledWith({
      where: { ownerIdentityId: 'owner-1', projectId: 'project-1', revokedAt: null },
      data: { revokedAt: now },
    });
    expect(tx.ownerAuthAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'tool_workspace_grant', outcome: 'revoked' }),
    }));
  });

  it('issues short-lived approval only for sensitive tools with a sufficient active grant', async () => {
    const { manager, tx } = setup();
    const approval = await manager.issueApproval(owner, 'project-1', 'process.run');
    expect(approval).toEqual({
      id: 'approval-1',
      scope: 'tool:process.run:workspace:project-1',
      expiresAt: new Date(now.getTime() + 2 * 60 * 1000),
    });
    expect(tx.toolExecutionApproval.create).toHaveBeenCalledOnce();
    expect(tx.ownerAuthAudit.create).toHaveBeenCalledOnce();
  });

  it('rejects approval for non-sensitive tools and grants lacking required capabilities', async () => {
    const { manager, tx } = setup({ grantCapabilities: ['filesystem.read'] });
    await expect(manager.issueApproval(owner, 'project-1', 'workspace.inspect'))
      .rejects.toThrow(/does not require/);
    await expect(manager.issueApproval(owner, 'project-1', 'process.run'))
      .rejects.toThrow(/lacks the tool capabilities/);
    expect(tx.toolExecutionApproval.create).not.toHaveBeenCalled();
  });
});
