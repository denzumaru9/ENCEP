ALTER TABLE "Project"
  ADD COLUMN "ownerIdentityId" TEXT;

CREATE INDEX "Project_ownerIdentityId_idx"
  ON "Project"("ownerIdentityId");

ALTER TABLE "Project"
  ADD CONSTRAINT "Project_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Task"
  ADD COLUMN "ownerIdentityId" TEXT;

CREATE INDEX "Task_ownerIdentityId_idx"
  ON "Task"("ownerIdentityId");

ALTER TABLE "Task"
  ADD CONSTRAINT "Task_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Conversation"
  ADD COLUMN "ownerIdentityId" TEXT;

CREATE INDEX "Conversation_ownerIdentityId_idx"
  ON "Conversation"("ownerIdentityId");

ALTER TABLE "Conversation"
  ADD CONSTRAINT "Conversation_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
