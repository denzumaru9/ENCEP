CREATE TYPE "LifecycleAuditOutcome" AS ENUM ('rejected');

CREATE TABLE "EngineeringLifecycleAudit" (
  "id" TEXT NOT NULL,
  "workItemId" TEXT NOT NULL,
  "expectedRevision" INTEGER NOT NULL,
  "requestedStatus" "EngineeringStatus" NOT NULL,
  "commitSha" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorKind" "LifecycleActorKind" NOT NULL,
  "outcome" "LifecycleAuditOutcome" NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineeringLifecycleAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineeringLifecycleAudit_workItemId_fkey"
    FOREIGN KEY ("workItemId") REFERENCES "EngineeringWorkItem"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "EngineeringLifecycleAudit_workItemId_createdAt_idx"
  ON "EngineeringLifecycleAudit"("workItemId", "createdAt");
CREATE INDEX "EngineeringLifecycleAudit_commitSha_requestedStatus_idx"
  ON "EngineeringLifecycleAudit"("commitSha", "requestedStatus");
