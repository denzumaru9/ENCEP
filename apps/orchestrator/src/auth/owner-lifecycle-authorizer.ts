import type { PrismaClient } from '@prisma/client';
import type { LifecycleAuthorizer, LifecyclePrincipal } from '../ecep/engineering-lifecycle.js';

/** Owner authorization is based on an active, persisted primary identity.
 * Callers must supply a principal created by the server-side session resolver.
 */
export class OwnerLifecycleAuthorizer implements LifecycleAuthorizer {
  constructor(private readonly prisma: PrismaClient) {}

  async isProjectOwner(principal: LifecyclePrincipal): Promise<boolean> {
    if (!principal.actorId || principal.actorKind !== 'project_owner') return false;
    const identity = await this.prisma.ownerIdentity.findFirst({
      where: { id: principal.actorId, singletonKey: 'primary', status: 'active' },
      select: { id: true },
    });
    return identity !== null;
  }
}
