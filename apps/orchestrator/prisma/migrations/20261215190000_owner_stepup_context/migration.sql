ALTER TABLE "OwnerSession"
  ADD COLUMN "stepUpContextHash" TEXT;

ALTER TABLE "OwnerAuthChallenge"
  ADD COLUMN "contextHash" TEXT,
  ADD COLUMN "sessionId" TEXT;

ALTER TABLE "OwnerAuthAudit"
  ADD COLUMN "scope" TEXT,
  ADD COLUMN "targetId" TEXT,
  ADD COLUMN "targetRevision" INTEGER,
  ADD COLUMN "targetCommitSha" TEXT;
