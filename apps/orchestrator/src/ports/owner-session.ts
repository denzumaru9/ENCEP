export interface OwnerSessionPrincipal {
  ownerIdentityId: string;
  providerUserId: string;
  providerLogin: string;
}

/** Minimal authenticated-owner capability required by realtime transport. */
export interface OwnerSessionResolver {
  resolveSession(token: string, now?: Date): Promise<OwnerSessionPrincipal | null>;
}

/** Reads persisted owner state without exposing the underlying ORM. */
export interface OwnerIdentityStatusReader {
  isActiveOwnerIdentity(ownerIdentityId: string): Promise<boolean>;
}
