CREATE TYPE "OwnerIdentityStatus" AS ENUM ('active', 'disabled');
CREATE TYPE "OwnerAuthChallengePurpose" AS ENUM ('oauth', 'passkey_registration', 'passkey_authentication', 'step_up');
CREATE TYPE "OwnerAuthAuditOutcome" AS ENUM ('success', 'rejected', 'revoked');

CREATE TABLE "OwnerIdentity" (
  "id" TEXT NOT NULL,
  "singletonKey" TEXT NOT NULL DEFAULT 'primary',
  "provider" TEXT NOT NULL DEFAULT 'github',
  "providerUserId" TEXT NOT NULL,
  "providerLogin" TEXT NOT NULL,
  "status" "OwnerIdentityStatus" NOT NULL DEFAULT 'active',
  "verifiedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OwnerIdentity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OwnerIdentity_singletonKey_key" ON "OwnerIdentity"("singletonKey");
CREATE UNIQUE INDEX "OwnerIdentity_providerUserId_key" ON "OwnerIdentity"("providerUserId");

CREATE TABLE "OwnerPasskey" (
  "id" TEXT NOT NULL,
  "ownerIdentityId" TEXT NOT NULL,
  "credentialId" TEXT NOT NULL,
  "publicKey" BYTEA NOT NULL,
  "signCount" BIGINT NOT NULL DEFAULT 0,
  "transports" TEXT[] NOT NULL,
  "deviceType" TEXT,
  "backedUp" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  CONSTRAINT "OwnerPasskey_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OwnerPasskey_ownerIdentityId_fkey" FOREIGN KEY ("ownerIdentityId")
    REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OwnerPasskey_credentialId_key" ON "OwnerPasskey"("credentialId");
CREATE INDEX "OwnerPasskey_ownerIdentityId_createdAt_idx" ON "OwnerPasskey"("ownerIdentityId", "createdAt");

CREATE TABLE "OwnerSession" (
  "id" TEXT NOT NULL,
  "ownerIdentityId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "csrfTokenHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "stepUpAt" TIMESTAMP(3),
  CONSTRAINT "OwnerSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OwnerSession_ownerIdentityId_fkey" FOREIGN KEY ("ownerIdentityId")
    REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OwnerSession_tokenHash_key" ON "OwnerSession"("tokenHash");
CREATE INDEX "OwnerSession_ownerIdentityId_expiresAt_idx" ON "OwnerSession"("ownerIdentityId", "expiresAt");
CREATE INDEX "OwnerSession_expiresAt_revokedAt_idx" ON "OwnerSession"("expiresAt", "revokedAt");

CREATE TABLE "OwnerAuthChallenge" (
  "id" TEXT NOT NULL,
  "ownerIdentityId" TEXT,
  "challengeHash" TEXT NOT NULL,
  "purpose" "OwnerAuthChallengePurpose" NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OwnerAuthChallenge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OwnerAuthChallenge_ownerIdentityId_fkey" FOREIGN KEY ("ownerIdentityId")
    REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OwnerAuthChallenge_challengeHash_key" ON "OwnerAuthChallenge"("challengeHash");
CREATE INDEX "OwnerAuthChallenge_purpose_expiresAt_consumedAt_idx" ON "OwnerAuthChallenge"("purpose", "expiresAt", "consumedAt");

CREATE TABLE "OwnerAuthAudit" (
  "id" TEXT NOT NULL,
  "ownerIdentityId" TEXT,
  "providerUserId" TEXT,
  "credentialId" TEXT,
  "action" TEXT NOT NULL,
  "outcome" "OwnerAuthAuditOutcome" NOT NULL,
  "reason" TEXT NOT NULL,
  "requestId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OwnerAuthAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OwnerAuthAudit_ownerIdentityId_fkey" FOREIGN KEY ("ownerIdentityId")
    REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "OwnerAuthAudit_ownerIdentityId_createdAt_idx" ON "OwnerAuthAudit"("ownerIdentityId", "createdAt");
CREATE INDEX "OwnerAuthAudit_providerUserId_createdAt_idx" ON "OwnerAuthAudit"("providerUserId", "createdAt");
CREATE INDEX "OwnerAuthAudit_action_outcome_createdAt_idx" ON "OwnerAuthAudit"("action", "outcome", "createdAt");
