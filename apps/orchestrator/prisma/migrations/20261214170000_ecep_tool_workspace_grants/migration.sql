-- Persist server-managed workspace capabilities for authenticated owner sessions.
CREATE TABLE "ToolWorkspaceGrant" (
    "id" TEXT NOT NULL,
    "ownerIdentityId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "capabilities" TEXT[] NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ToolWorkspaceGrant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ToolWorkspaceGrant_capabilities_nonempty_check" CHECK (cardinality("capabilities") > 0)
);

CREATE UNIQUE INDEX "ToolWorkspaceGrant_ownerIdentityId_projectId_key"
ON "ToolWorkspaceGrant"("ownerIdentityId", "projectId");

CREATE INDEX "ToolWorkspaceGrant_projectId_revokedAt_expiresAt_idx"
ON "ToolWorkspaceGrant"("projectId", "revokedAt", "expiresAt");

ALTER TABLE "ToolWorkspaceGrant"
ADD CONSTRAINT "ToolWorkspaceGrant_ownerIdentityId_fkey"
FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ToolWorkspaceGrant"
ADD CONSTRAINT "ToolWorkspaceGrant_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
