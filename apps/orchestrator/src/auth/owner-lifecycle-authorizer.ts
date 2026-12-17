import type { PrismaClient } from '@prisma/client';
import type { LifecycleAuthorizer, LifecyclePrincipal } from '../ecep/engineering-lifecycle.js';
import { ownerStepUpContextHash } from './owner-identity-store.js';

const STEP_UP_FRESHNESS_MS = 5 * 60 * 1000;

/** Owner authorization is based on an active identity and the exact verified session.
 * Acceptance transitions require a recent passkey step-up on that same session.
 */
export class OwnerLifecycleAuthorizer implements LifecycleAuthorizer {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async isProjectOwner(principal: LifecyclePrincipal, context: { workItemId: string; revision: number; commitSha: string }): Promise<boolean> {
    if (!principal.actorId || principal.actorKind !== 'project_owner' || !principal.sessionId) return false;
    const now = this.clock();
    const contextHash = ownerStepUpContextHash(context);
    const identity = await this.prisma.ownerIdentity.findFirst({
      where: { id: principal.actorId, singletonKey: 'primary', status: 'active' },
      select: { id: true },
    });
    if (!identity) return false;
    const session = await this.prisma.ownerSession.findFirst({
      where: {
        id: principal.sessionId,
        ownerIdentityId: principal.actorId,
        revokedAt: null,
        expiresAt: { gt: now },
        stepUpAt: { gte: new Date(now.getTime() - STEP_UP_FRESHNESS_MS), lte: now },
        stepUpContextHash: contextHash,
      },
      select: { id: true },
    });
    return session !== null;
  }
}
