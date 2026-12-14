export interface OwnerSessionPrincipal {
  ownerIdentityId: string;
  providerUserId: string;
  providerLogin: string;
}

/** Minimal authenticated-owner capability required by realtime transport. */
export interface OwnerSessionResolver {
  resolveSession(token: string, now?: Date): Promise<OwnerSessionPrincipal | null>;
}
