-- W1-2: richer listings (salary, job type, tags, apply link), expiry, and the same job on another site.
ALTER TABLE "SourceListing" ADD COLUMN "expiresAt" DATETIME;
ALTER TABLE "SourceListing" ADD COLUMN "details" TEXT;
ALTER TABLE "SourceListing" ADD COLUMN "sameJobKey" TEXT;

CREATE INDEX "SourceListing_sameJobKey_idx" ON "SourceListing"("sameJobKey");

CREATE INDEX "SourceListing_expiresAt_idx" ON "SourceListing"("expiresAt");
