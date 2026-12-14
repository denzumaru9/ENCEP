CREATE TYPE "EvidenceKind" AS ENUM ('diff', 'test', 'build', 'ci', 'review', 'benchmark', 'artifact', 'security');
CREATE TYPE "EvidenceOutcome" AS ENUM ('passed', 'failed', 'warning', 'informational');
CREATE TYPE "QualityGateStatus" AS ENUM ('passed', 'failed', 'blocked');

CREATE TABLE "EvidenceRecord" (
  "id" TEXT NOT NULL,
  "kind" "EvidenceKind" NOT NULL,
  "outcome" "EvidenceOutcome" NOT NULL,
  "commitSha" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "summary" TEXT NOT NULL,
  "artifactRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvidenceRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EvidenceRecord_commitSha_observedAt_idx" ON "EvidenceRecord"("commitSha", "observedAt");
CREATE INDEX "EvidenceRecord_kind_commitSha_idx" ON "EvidenceRecord"("kind", "commitSha");

CREATE TABLE "QualityGateResult" (
  "id" TEXT NOT NULL,
  "gateId" TEXT NOT NULL,
  "commitSha" TEXT NOT NULL,
  "status" "QualityGateStatus" NOT NULL,
  "evaluatedAt" TIMESTAMP(3) NOT NULL,
  "evidenceIds" TEXT[] NOT NULL,
  "missingKinds" "EvidenceKind"[] NOT NULL,
  "staleEvidenceIds" TEXT[] NOT NULL,
  "failedEvidenceIds" TEXT[] NOT NULL,
  "warningEvidenceIds" TEXT[] NOT NULL,
  CONSTRAINT "QualityGateResult_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "QualityGateResult_gateId_commitSha_evaluatedAt_idx"
ON "QualityGateResult"("gateId", "commitSha", "evaluatedAt");
