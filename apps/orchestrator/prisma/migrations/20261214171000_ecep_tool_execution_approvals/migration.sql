-- Persist owner-scoped, expiring, single-use approvals for sensitive tool calls.
CREATE TABLE "ToolExecutionApproval" (
    "id" TEXT NOT NULL,
    "ownerIdentityId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ToolExecutionApproval_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ToolExecutionApproval_ownerIdentityId_scope_expiresAt_idx"
ON "ToolExecutionApproval"("ownerIdentityId", "scope", "expiresAt");

ALTER TABLE "ToolExecutionApproval"
ADD CONSTRAINT "ToolExecutionApproval_ownerIdentityId_fkey"
FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
