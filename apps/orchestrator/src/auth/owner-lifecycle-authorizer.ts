import type { OwnerIdentityStatusReader } from '../ports/owner-session.js';
import type { LifecycleAuthorizer, LifecyclePrincipal } from '../ecep/engineering-lifecycle.js';

/** Owner authorization depends on a persistence capability, not a concrete ORM. */
export class OwnerLifecycleAuthorizer implements LifecycleAuthorizer {
  constructor(private readonly identities: OwnerIdentityStatusReader) {}

  async isProjectOwner(principal: LifecyclePrincipal): Promise<boolean> {
    if (!principal.actorId || principal.actorKind !== 'project_owner') return false;
    return this.identities.isActiveOwnerIdentity(principal.actorId);
  }
}
