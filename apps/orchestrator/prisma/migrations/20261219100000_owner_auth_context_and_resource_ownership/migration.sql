ALTER TABLE "Session" ADD COLUMN "ownerIdentityId" TEXT;
ALTER TABLE "Project" ADD COLUMN "ownerIdentityId" TEXT;
ALTER TABLE "Task" ADD COLUMN "ownerIdentityId" TEXT;
ALTER TABLE "Conversation" ADD COLUMN "ownerIdentityId" TEXT;

ALTER TABLE "OwnerSession" ADD COLUMN "stepUpContextHash" TEXT;
ALTER TABLE "OwnerAuthChallenge" ADD COLUMN "contextHash" TEXT;
ALTER TABLE "OwnerAuthChallenge" ADD COLUMN "sessionId" TEXT;
ALTER TABLE "OwnerAuthAudit" ADD COLUMN "scope" TEXT;
ALTER TABLE "OwnerAuthAudit" ADD COLUMN "targetId" TEXT;
ALTER TABLE "OwnerAuthAudit" ADD COLUMN "targetRevision" INTEGER;
ALTER TABLE "OwnerAuthAudit" ADD COLUMN "targetCommitSha" TEXT;

ALTER TABLE "Session" ADD CONSTRAINT "Session_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Task" ADD CONSTRAINT "Task_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_ownerIdentityId_fkey"
  FOREIGN KEY ("ownerIdentityId") REFERENCES "OwnerIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Session_ownerIdentityId_idx" ON "Session"("ownerIdentityId");
CREATE INDEX "Project_ownerIdentityId_idx" ON "Project"("ownerIdentityId");
CREATE INDEX "Task_ownerIdentityId_idx" ON "Task"("ownerIdentityId");
CREATE INDEX "Conversation_ownerIdentityId_idx" ON "Conversation"("ownerIdentityId");
