-- Phase 4: Creator Intelligence & Goal Engine
CREATE TABLE "CreatorProfile" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "vision" TEXT,
  "mission" TEXT,
  "operatingPrinciples" JSONB,
  "preferredLanguage" TEXT NOT NULL DEFAULT 'id',
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  "costPosture" TEXT NOT NULL DEFAULT 'FREE_FIRST',
  "autonomyPreference" TEXT NOT NULL DEFAULT 'CREATOR_APPROVAL',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorProfile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorProfile_creatorId_key" ON "CreatorProfile"("creatorId");
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CreatorGoal" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "desiredOutcome" TEXT,
  "category" TEXT NOT NULL DEFAULT 'GENERAL',
  "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "targetDate" TIMESTAMP(3),
  "successCriteria" JSONB,
  "progressNote" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorGoal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreatorGoal_creatorId_status_priority_sortOrder_idx" ON "CreatorGoal"("creatorId","status","priority","sortOrder");
CREATE INDEX "CreatorGoal_creatorId_targetDate_idx" ON "CreatorGoal"("creatorId","targetDate");
ALTER TABLE "CreatorGoal" ADD CONSTRAINT "CreatorGoal_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CreatorConstraint" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "provenance" TEXT NOT NULL DEFAULT 'EXPLICIT',
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorConstraint_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreatorConstraint_creatorId_active_category_idx" ON "CreatorConstraint"("creatorId","active","category");
ALTER TABLE "CreatorConstraint" ADD CONSTRAINT "CreatorConstraint_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CreatorPreference" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "provenance" TEXT NOT NULL DEFAULT 'EXPLICIT',
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorPreference_creatorId_key_key" ON "CreatorPreference"("creatorId","key");
CREATE INDEX "CreatorPreference_creatorId_pinned_idx" ON "CreatorPreference"("creatorId","pinned");
ALTER TABLE "CreatorPreference" ADD CONSTRAINT "CreatorPreference_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CreatorMemory" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "provenance" TEXT NOT NULL DEFAULT 'EXPLICIT',
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "expiresAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorMemory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreatorMemory_creatorId_archivedAt_pinned_idx" ON "CreatorMemory"("creatorId","archivedAt","pinned");
CREATE INDEX "CreatorMemory_creatorId_expiresAt_idx" ON "CreatorMemory"("creatorId","expiresAt");
ALTER TABLE "CreatorMemory" ADD CONSTRAINT "CreatorMemory_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant the new context permissions to Creator accounts that already exist.
INSERT INTO "CreatorPermission" ("id", "creatorId", "resource", "action", "granted", "createdAt", "updatedAt")
SELECT 'creator_context_read_' || "id", "id", 'creator_context', 'read', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Creator"
ON CONFLICT ("creatorId", "resource", "action") DO NOTHING;

INSERT INTO "CreatorPermission" ("id", "creatorId", "resource", "action", "granted", "createdAt", "updatedAt")
SELECT 'creator_context_manage_' || "id", "id", 'creator_context', 'manage', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Creator"
ON CONFLICT ("creatorId", "resource", "action") DO NOTHING;
