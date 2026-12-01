ALTER TABLE "CredentialDownload" ADD COLUMN "reauthenticationId" TEXT;

-- Historical tickets have no proof binding. An unconsumed ticket (at most
-- two minutes old) can be reissued within its batch's original 24-hour window.
UPDATE "CredentialDownload" SET "expiresAt" = CURRENT_TIMESTAMP
WHERE "consumedAt" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP;
