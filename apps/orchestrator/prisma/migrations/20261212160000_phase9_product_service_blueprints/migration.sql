CREATE TYPE "ProductServiceBlueprintKind" AS ENUM ('PRODUCT', 'SERVICE');
CREATE TYPE "ProductServiceBlueprintStatus" AS ENUM (
  'INCOMPLETE',
  'DRAFT',
  'NEEDS_REVIEW',
  'APPROVED_FOR_PLANNING',
  'REJECTED',
  'ARCHIVED'
);

CREATE TABLE "ProductServiceBlueprint" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "opportunityId" TEXT NOT NULL,
  "kind" "ProductServiceBlueprintKind" NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "customerSegment" VARCHAR(300) NOT NULL,
  "problemStatement" TEXT NOT NULL,
  "desiredOutcome" TEXT NOT NULL,
  "evidenceSnapshot" JSONB NOT NULL,
  "creatorAssumptions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "missingInformation" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "assemblerVersion" TEXT NOT NULL DEFAULT '1',
  "status" "ProductServiceBlueprintStatus" NOT NULL DEFAULT 'DRAFT',
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductServiceBlueprint_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductServiceBlueprint_id_creatorId_key" UNIQUE ("id", "creatorId"),
  CONSTRAINT "ProductServiceBlueprint_creatorId_fkey"
    FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductServiceBlueprint_opportunityId_creatorId_fkey"
    FOREIGN KEY ("opportunityId", "creatorId")
    REFERENCES "OpportunityRecord"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ProductServiceBlueprint_creatorId_status_updatedAt_idx"
  ON "ProductServiceBlueprint"("creatorId", "status", "updatedAt");
CREATE INDEX "ProductServiceBlueprint_opportunityId_creatorId_createdAt_idx"
  ON "ProductServiceBlueprint"("opportunityId", "creatorId", "createdAt");

-- Grant the dedicated blueprint permissions to existing Creator accounts.
INSERT INTO "CreatorPermission" ("id", "creatorId", "resource", "action", "granted", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, c."id", p."resource", p."action", TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Creator" c
CROSS JOIN (VALUES
  ('product_service_blueprint', 'read'),
  ('product_service_blueprint', 'manage')
) AS p("resource", "action")
ON CONFLICT ("creatorId", "resource", "action") DO NOTHING;
