ALTER TABLE "Session"
  ADD COLUMN "ownerIdentityId" TEXT;

CREATE INDEX "Session_ownerIdentityId_status_lastActive_idx"
  ON "Session"("ownerIdentityId", "status", "lastActive");

ALTER TABLE "Session"
  ADD CONSTRAINT "Session_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
