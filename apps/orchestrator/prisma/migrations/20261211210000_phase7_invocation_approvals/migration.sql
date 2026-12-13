CREATE TABLE "ProviderInvocationApproval" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "capabilityId" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProviderInvocationApproval_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProviderInvocationApproval_id_creatorId_key"
  ON "ProviderInvocationApproval"("id", "creatorId");
CREATE UNIQUE INDEX "ProviderInvocationApproval_tokenHash_key"
  ON "ProviderInvocationApproval"("tokenHash");
CREATE INDEX "ProviderInvocationApproval_creatorId_capabilityId_expiresAt_idx"
  ON "ProviderInvocationApproval"("creatorId", "capabilityId", "expiresAt");
CREATE INDEX "ProviderInvocationApproval_connectionId_creatorId_consumedAt_expiresAt_idx"
  ON "ProviderInvocationApproval"("connectionId", "creatorId", "consumedAt", "expiresAt");

ALTER TABLE "ProviderInvocationApproval"
  ADD CONSTRAINT "ProviderInvocationApproval_connectionId_creatorId_fkey"
  FOREIGN KEY ("connectionId", "creatorId")
  REFERENCES "ProviderConnection"("id", "creatorId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProviderInvocationApproval"
  ADD CONSTRAINT "ProviderInvocationApproval_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
