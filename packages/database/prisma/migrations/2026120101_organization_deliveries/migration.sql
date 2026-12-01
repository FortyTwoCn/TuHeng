ALTER TABLE "CredentialDeliveryBatch"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'ACCOUNT_CREATED',
  ADD COLUMN "rosterImportId" TEXT REFERENCES "RosterImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "CredentialDeliveryBatch_rosterImportId_key" ON "CredentialDeliveryBatch"("rosterImportId");
ALTER TABLE "CredentialDeliveryItem" ADD COLUMN "deliveredAt" TIMESTAMP(3);

UPDATE "CredentialDeliveryBatch" b SET "source" = 'PASSWORD_RESET'
WHERE EXISTS (SELECT 1 FROM "CredentialDeliveryItem" i WHERE i."batchId" = b.id AND i."credentialVersion" > 1);
UPDATE "CredentialDeliveryBatch" b SET "source" = 'ROSTER_IMPORT', "rosterImportId" = r.id
FROM "RosterImportBatch" r WHERE r.result->>'credentialBatchId' = b.id AND r."schoolId" = b."schoolId";
UPDATE "CredentialDeliveryItem" i SET "deliveredAt" = prior.first_download
FROM (
  SELECT "resourceId", details->>'kind' AS kind, MIN("createdAt") AS first_download
  FROM "AuditLog" WHERE action = 'INITIAL_CREDENTIALS_DOWNLOADED'
  GROUP BY "resourceId", details->>'kind'
) prior, "User" u
WHERE i."accountId" = u.id AND i."batchId" = prior."resourceId" AND u.kind = prior.kind;
