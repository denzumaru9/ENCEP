import type { PrismaClient } from '@prisma/client';
import type { AuthenticatedToolPrincipal } from './tool-registry.js';

export interface VerifiedOwnerSessionPrincipal {
  actorId: string;
  actorKind: 'project_owner';
}

export interface ActiveWorkspaceGrant {
  ownerIdentityId: string;
  workspaceId: string;
  capabilities: readonly string[];
}

export interface WorkspaceGrantReader {
  findActiveGrant(
    ownerIdentityId: string,
    workspaceId: string,
    now: Date,
  ): Promise<ActiveWorkspaceGrant | null>;
}

const ALLOWED_TOOL_CAPABILITIES = new Set([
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

/**
 * Resolves tool permissions only from a verified owner session and persisted
 * server-side grants. Workspace IDs and capabilities from socket payloads are
 * never accepted as authorization input.
 */
export class ToolPrincipalResolver {
  constructor(private readonly grants: WorkspaceGrantReader) {}

  async resolve(
    owner: VerifiedOwnerSessionPrincipal | null,
    workspaceId: string,
    now = new Date(),
  ): Promise<AuthenticatedToolPrincipal> {
    if (!owner || owner.actorKind !== 'project_owner' || !owner.actorId.trim()) {
      throw new Error('A verified project-owner session is required');
    }
    if (!workspaceId.trim()) throw new Error('Workspace ID is required');

    const grant = await this.grants.findActiveGrant(owner.actorId, workspaceId, now);
    if (!grant || grant.ownerIdentityId !== owner.actorId || grant.workspaceId !== workspaceId) {
      throw new Error('No active tool grant exists for this workspace');
    }
    if (grant.capabilities.length === 0 || grant.capabilities.some(capability => !ALLOWED_TOOL_CAPABILITIES.has(capability))) {
      throw new Error('Workspace grant contains an unsupported capability');
    }

    return Object.freeze({
      subjectId: owner.actorId,
      workspaceIds: Object.freeze([workspaceId]),
      capabilities: Object.freeze([...new Set(grant.capabilities)]),
    });
  }
}

/** Prisma-backed source of truth; the caller supplies only server-derived IDs. */
export class PrismaWorkspaceGrantReader implements WorkspaceGrantReader {
  constructor(private readonly prisma: PrismaClient) {}

  async findActiveGrant(
    ownerIdentityId: string,
    workspaceId: string,
    now: Date,
  ): Promise<ActiveWorkspaceGrant | null> {
    const owner = await this.prisma.ownerIdentity.findUnique({
      where: { id: ownerIdentityId },
      select: {
        status: true,
        toolWorkspaceGrants: {
          where: {
            projectId: workspaceId,
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          select: {
            projectId: true,
            capabilities: true,
            project: { select: { status: true } },
          },
        },
      },
    });
    if (!owner || owner.status !== 'active') return null;
    const grant = owner.toolWorkspaceGrants.find(item => item.project.status === 'ACTIVE');
    if (!grant) return null;
    return {
      ownerIdentityId,
      workspaceId: grant.projectId,
      capabilities: grant.capabilities,
    };
  }
}
