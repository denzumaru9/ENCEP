CREATE TYPE "KnowledgeSourceKind" AS ENUM ('USER_TEXT', 'PROJECT_FILE', 'APPROVED_PUBLIC_SOURCE', 'CONNECTED_SOURCE');
CREATE TYPE "KnowledgeTrustClass" AS ENUM ('USER_SUPPLIED', 'INTERNAL', 'EXTERNAL_UNVERIFIED');
CREATE TYPE "KnowledgeSourcePolicyState" AS ENUM ('PENDING', 'APPROVED', 'PAUSED', 'REVOKED');
CREATE TYPE "KnowledgeFreshnessState" AS ENUM ('CURRENT', 'STALE', 'UNKNOWN', 'SUPERSEDED');
CREATE TYPE "KnowledgeIngestionStatus" AS ENUM ('ACCEPTED', 'PROCESSING', 'INDEXED', 'FAILED', 'CANCELLED');

CREATE TABLE "KnowledgeSource" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "kind" "KnowledgeSourceKind" NOT NULL,
  "displayName" TEXT NOT NULL,
  "canonicalLocator" TEXT,
  "trustClass" "KnowledgeTrustClass" NOT NULL DEFAULT 'USER_SUPPLIED',
  "policyState" "KnowledgeSourcePolicyState" NOT NULL DEFAULT 'PENDING',
  "lastCheckedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "KnowledgeSource_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KnowledgeSource_id_creatorId_key" ON "KnowledgeSource"("id", "creatorId");
CREATE UNIQUE INDEX "KnowledgeSource_creatorId_canonicalLocator_key" ON "KnowledgeSource"("creatorId", "canonicalLocator");
CREATE INDEX "KnowledgeSource_creatorId_policyState_kind_idx" ON "KnowledgeSource"("creatorId", "policyState", "kind");
ALTER TABLE "KnowledgeSource" ADD CONSTRAINT "KnowledgeSource_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "KnowledgeRecord" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "language" TEXT,
  "contentHash" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "publishedAt" TIMESTAMP(3),
  "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "indexedAt" TIMESTAMP(3),
  "freshnessState" "KnowledgeFreshnessState" NOT NULL DEFAULT 'UNKNOWN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "KnowledgeRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KnowledgeRecord_id_creatorId_key" ON "KnowledgeRecord"("id", "creatorId");
CREATE UNIQUE INDEX "KnowledgeRecord_sourceId_contentHash_version_key" ON "KnowledgeRecord"("sourceId", "contentHash", "version");
CREATE INDEX "KnowledgeRecord_creatorId_freshnessState_retrievedAt_idx" ON "KnowledgeRecord"("creatorId", "freshnessState", "retrievedAt");
CREATE INDEX "KnowledgeRecord_sourceId_contentHash_idx" ON "KnowledgeRecord"("sourceId", "contentHash");
ALTER TABLE "KnowledgeRecord" ADD CONSTRAINT "KnowledgeRecord_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KnowledgeRecord" ADD CONSTRAINT "KnowledgeRecord_sourceId_creatorId_fkey"
  FOREIGN KEY ("sourceId", "creatorId") REFERENCES "KnowledgeSource"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "KnowledgeChunk" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "chunkIndex" INTEGER NOT NULL,
  "locator" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KnowledgeChunk_id_creatorId_key" ON "KnowledgeChunk"("id", "creatorId");
CREATE UNIQUE INDEX "KnowledgeChunk_recordId_chunkIndex_key" ON "KnowledgeChunk"("recordId", "chunkIndex");
CREATE INDEX "KnowledgeChunk_creatorId_recordId_idx" ON "KnowledgeChunk"("creatorId", "recordId");
CREATE INDEX "KnowledgeChunk_content_fts_idx" ON "KnowledgeChunk" USING GIN (to_tsvector('simple', "content"));
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_recordId_creatorId_fkey"
  FOREIGN KEY ("recordId", "creatorId") REFERENCES "KnowledgeRecord"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "EvidenceReference" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "locator" TEXT NOT NULL,
  "excerpt" TEXT,
  "trustClass" "KnowledgeTrustClass" NOT NULL,
  "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceReference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EvidenceReference_id_creatorId_key" ON "EvidenceReference"("id", "creatorId");
CREATE INDEX "EvidenceReference_creatorId_recordId_retrievedAt_idx" ON "EvidenceReference"("creatorId", "recordId", "retrievedAt");
ALTER TABLE "EvidenceReference" ADD CONSTRAINT "EvidenceReference_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvidenceReference" ADD CONSTRAINT "EvidenceReference_recordId_creatorId_fkey"
  FOREIGN KEY ("recordId", "creatorId") REFERENCES "KnowledgeRecord"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "KnowledgeIngestionJob" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "status" "KnowledgeIngestionStatus" NOT NULL DEFAULT 'ACCEPTED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "errorCode" TEXT,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "KnowledgeIngestionJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KnowledgeIngestionJob_id_creatorId_key" ON "KnowledgeIngestionJob"("id", "creatorId");
CREATE UNIQUE INDEX "KnowledgeIngestionJob_creatorId_idempotencyKey_key" ON "KnowledgeIngestionJob"("creatorId", "idempotencyKey");
CREATE INDEX "KnowledgeIngestionJob_creatorId_status_createdAt_idx" ON "KnowledgeIngestionJob"("creatorId", "status", "createdAt");
ALTER TABLE "KnowledgeIngestionJob" ADD CONSTRAINT "KnowledgeIngestionJob_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KnowledgeIngestionJob" ADD CONSTRAINT "KnowledgeIngestionJob_sourceId_creatorId_fkey"
  FOREIGN KEY ("sourceId", "creatorId") REFERENCES "KnowledgeSource"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE;
