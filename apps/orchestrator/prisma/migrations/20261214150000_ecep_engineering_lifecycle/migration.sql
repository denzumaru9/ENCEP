CREATE TYPE "EngineeringStatus" AS ENUM ('planned', 'implemented', 'tested', 'validated', 'accepted');
CREATE TYPE "LifecycleActorKind" AS ENUM ('system', 'contributor', 'project_owner');
CREATE TYPE "LifecycleEventType" AS ENUM ('transition', 'revision_reset');

CREATE TABLE "EngineeringWorkItem" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "status" "EngineeringStatus" NOT NULL DEFAULT 'planned',
  "revision" INTEGER NOT NULL DEFAULT 0,
  "commitSha" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EngineeringWorkItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngineeringLifecycleTransition" (
  "id" TEXT NOT NULL,
  "workItemId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "eventType" "LifecycleEventType" NOT NULL,
  "fromStatus" "EngineeringStatus" NOT NULL,
  "toStatus" "EngineeringStatus" NOT NULL,
  "commitSha" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorKind" "LifecycleActorKind" NOT NULL,
  "reason" TEXT NOT NULL,
  "evidenceIds" TEXT[] NOT NULL,
  "approval" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineeringLifecycleTransition_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineeringLifecycleTransition_workItemId_fkey"
    FOREIGN KEY ("workItemId") REFERENCES "EngineeringWorkItem"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "EngineeringLifecycleTransition_workItemId_revision_key"
  ON "EngineeringLifecycleTransition"("workItemId", "revision");
CREATE INDEX "EngineeringWorkItem_status_updatedAt_idx"
  ON "EngineeringWorkItem"("status", "updatedAt");
CREATE INDEX "EngineeringLifecycleTransition_workItemId_createdAt_idx"
  ON "EngineeringLifecycleTransition"("workItemId", "createdAt");
CREATE INDEX "EngineeringLifecycleTransition_commitSha_toStatus_idx"
  ON "EngineeringLifecycleTransition"("commitSha", "toStatus");
