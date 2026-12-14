import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { ToolApproval, ToolRegistry } from './tool-registry.js';

export interface VerifiedToolOwnerPrincipal {
  actorId: string;
  actorKind: 'project_owner';
  /** Session ID resolved from the HttpOnly owner cookie; revalidated for every mutation. */
  sessionId: string;
}

export interface WorkspaceGrantRequest {
  workspaceId: string;
  capabilities: readonly string[];
  expiresAt: Date;
  requestId?: string;
}

const ALLOWED_CAPABILITIES = new Set([
  'filesystem.read',
  'filesystem.write',
  'git.read',
  'git.write',
  'build.execute',
  'test.execute',
  'process.execute',
  'network.access',
  'artifact.write',
]);

const STEP_UP_MAX_AGE_MS = 5 * 60 * 1000;
const MAX_GRANT_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const APPROVAL_LIFETIME_MS = 2 * 60 * 1000;

function requirePrincipal(
  principal: VerifiedToolOwnerPrincipal | null,
): asserts principal is VerifiedToolOwnerPrincipal {
  if (!principal || principal.actorKind !== 'project_owner' ||
      !principal.actorId.trim() || !principal.sessionId.trim()) {
    throw new Error('A verified project-owner session is required');
  }
}

async function requireActiveStepUp(
  tx: Prisma.TransactionClient,
  principal: VerifiedToolOwnerPrincipal,
  now: Date,
): Promise<void> {
  // Conditional update acquires a row lock and closes the revoke-vs-mutation
  // race: a concurrently revoked/expired session cannot authorize this write.
  const session = await tx.ownerSession.updateMany({
    where: {
      id: principal.sessionId,
      ownerIdentityId: principal.actorId,
      revokedAt: null,
      expiresAt: { gt: now },
      stepUpAt: { gt: new Date(now.getTime() - STEP_UP_MAX_AGE_MS), lte: now },
    },
    data: { lastSeenAt: now },
  });
  if (session.count !== 1) throw new Error('A recent verified owner step-up on an active session is required');
}

function requireWorkspaceId(workspaceId: string): void {
  if (typeof workspaceId !== 'string' || !workspaceId.trim()) {
    throw new Error('Workspace ID is required');
  }
}

/**
 * Owner-only grant and approval mutations. Callers must pass a principal
 * derived from the current server-side session. The session ID and recent
 * step-up state are revalidated against the database for every mutation.
 * This service is not an HTTP/WebSocket endpoint.
 */
export class ToolAuthorizationManager {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly registry: ToolRegistry,
    private readonly clock: () => Date = () => new Date(),
    private readonly createId: () => string = randomUUID,
  ) {}

  async grantWorkspace(
    principal: VerifiedToolOwnerPrincipal | null,
    request: WorkspaceGrantRequest,
  ) {
    const now = this.clock();
    requirePrincipal(principal);
    requireWorkspaceId(request.workspaceId);

    const capabilities = [...new Set(request.capabilities)];
    if (capabilities.length === 0 || capabilities.some(value => !ALLOWED_CAPABILITIES.has(value))) {
      throw new Error('Workspace grant must contain supported capabilities');
    }
    const expiry = request.expiresAt.getTime();
    if (!Number.isFinite(expiry) || expiry <= now.getTime() ||
        expiry > now.getTime() + MAX_GRANT_LIFETIME_MS) {
      throw new Error('Workspace grant expiry must be within the next 30 days');
    }

    return this.prisma.$transaction(async (tx) => {
      await requireActiveStepUp(tx, principal, now);
      const owner = await tx.ownerIdentity.findUnique({
        where: { id: principal.actorId },
        select: { status: true, providerUserId: true },
      });
      if (!owner || owner.status !== 'active') throw new Error('Active owner identity is required');
      const project = await tx.project.findUnique({
        where: { id: request.workspaceId },
        select: { status: true },
      });
      if (!project || project.status !== 'ACTIVE') throw new Error('Active workspace is required');

      const grant = await tx.toolWorkspaceGrant.upsert({
        where: { ownerIdentityId_projectId: { ownerIdentityId: principal.actorId, projectId: request.workspaceId } },
        create: {
          ownerIdentityId: principal.actorId,
          projectId: request.workspaceId,
          capabilities,
          expiresAt: request.expiresAt,
        },
        update: { capabilities, expiresAt: request.expiresAt, revokedAt: null },
      });
      await tx.ownerAuthAudit.create({ data: {
        ownerIdentityId: principal.actorId,
        providerUserId: owner.providerUserId,
        action: 'tool_workspace_grant',
        outcome: 'success',
        reason: JSON.stringify({ workspaceId: request.workspaceId, capabilities, expiresAt: request.expiresAt.toISOString() }),
        requestId: request.requestId,
        createdAt: now,
      } });
      return grant;
    });
  }

  async revokeWorkspace(
    principal: VerifiedToolOwnerPrincipal | null,
    workspaceId: string,
    requestId?: string,
  ): Promise<boolean> {
    const now = this.clock();
    requirePrincipal(principal);
    requireWorkspaceId(workspaceId);

    return this.prisma.$transaction(async (tx) => {
      await requireActiveStepUp(tx, principal, now);
      const owner = await tx.ownerIdentity.findUnique({
        where: { id: principal.actorId },
        select: { status: true, providerUserId: true },
      });
      if (!owner || owner.status !== 'active') throw new Error('Active owner identity is required');
      const result = await tx.toolWorkspaceGrant.updateMany({
        where: { ownerIdentityId: principal.actorId, projectId: workspaceId, revokedAt: null },
        data: { revokedAt: now },
      });
      if (result.count !== 1) return false;
      await tx.ownerAuthAudit.create({ data: {
        ownerIdentityId: principal.actorId,
        providerUserId: owner.providerUserId,
        action: 'tool_workspace_grant',
        outcome: 'revoked',
        reason: JSON.stringify({ workspaceId }),
        requestId,
        createdAt: now,
      } });
      return true;
    });
  }

  async issueApproval(
    principal: VerifiedToolOwnerPrincipal | null,
    workspaceId: string,
    toolId: string,
    requestId?: string,
  ): Promise<ToolApproval> {
    const now = this.clock();
    requirePrincipal(principal);
    requireWorkspaceId(workspaceId);
    const definition = this.registry.get(toolId);
    const sensitive = definition.approvalRequired || definition.risk === 'execute' || definition.risk === 'external';
    if (!sensitive) throw new Error('This tool does not require an owner approval');

    return this.prisma.$transaction(async (tx) => {
      await requireActiveStepUp(tx, principal, now);
      const owner = await tx.ownerIdentity.findUnique({
        where: { id: principal.actorId },
        select: { status: true, providerUserId: true },
      });
      if (!owner || owner.status !== 'active') throw new Error('Active owner identity is required');
      const grant = await tx.toolWorkspaceGrant.findUnique({
        where: { ownerIdentityId_projectId: { ownerIdentityId: principal.actorId, projectId: workspaceId } },
        select: {
          capabilities: true,
          expiresAt: true,
          revokedAt: true,
          project: { select: { status: true } },
        },
      });
      if (!grant || grant.revokedAt || grant.project.status !== 'ACTIVE' ||
          grant.expiresAt.getTime() <= now.getTime()) {
        throw new Error('An active workspace grant is required');
      }
      if (!definition.requiredCapabilities.every(capability => grant.capabilities.includes(capability))) {
        throw new Error('Workspace grant lacks the tool capabilities');
      }

      const scope = `tool:${definition.id}:workspace:${workspaceId}`;
      const expiresAt = new Date(now.getTime() + APPROVAL_LIFETIME_MS);
      const approval = await tx.toolExecutionApproval.create({
        data: { id: this.createId(), ownerIdentityId: principal.actorId, scope, expiresAt, createdAt: now },
        select: { id: true, scope: true, expiresAt: true },
      });
      await tx.ownerAuthAudit.create({ data: {
        ownerIdentityId: principal.actorId,
        providerUserId: owner.providerUserId,
        action: 'tool_execution_approval',
        outcome: 'success',
        reason: JSON.stringify({ workspaceId, toolId: definition.id, scope, expiresAt: expiresAt.toISOString() }),
        requestId,
        createdAt: now,
      } });
      return approval;
    });
  }
}
