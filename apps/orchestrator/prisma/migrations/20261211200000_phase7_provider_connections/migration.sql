CREATE TYPE "ProviderConnectionStatus" AS ENUM ('PENDING', 'CONNECTED', 'PAUSED', 'REVOKED', 'EXPIRED');

CREATE TABLE "ProviderConnection" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "accountLabel" TEXT NOT NULL,
  "grantedScopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status" "ProviderConnectionStatus" NOT NULL DEFAULT 'PENDING',
  "connectedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProviderConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProviderConnection_id_creatorId_key"
  ON "ProviderConnection"("id", "creatorId");
CREATE UNIQUE INDEX "ProviderConnection_creatorId_providerId_accountLabel_key"
  ON "ProviderConnection"("creatorId", "providerId", "accountLabel");
CREATE INDEX "ProviderConnection_creatorId_providerId_status_updatedAt_idx"
  ON "ProviderConnection"("creatorId", "providerId", "status", "updatedAt");
CREATE INDEX "ProviderConnection_creatorId_status_updatedAt_idx"
  ON "ProviderConnection"("creatorId", "status", "updatedAt");

ALTER TABLE "ProviderConnection"
  ADD CONSTRAINT "ProviderConnection_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
