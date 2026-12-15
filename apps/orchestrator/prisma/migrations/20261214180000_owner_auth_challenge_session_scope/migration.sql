ALTER TABLE "OwnerAuthChallenge"
  ADD COLUMN "sessionId" TEXT;

ALTER TABLE "OwnerAuthChallenge"
  ADD CONSTRAINT "OwnerAuthChallenge_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "OwnerSession"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "OwnerAuthChallenge_sessionId_purpose_expiresAt_consumedAt_idx"
  ON "OwnerAuthChallenge"("sessionId", "purpose", "expiresAt", "consumedAt");
