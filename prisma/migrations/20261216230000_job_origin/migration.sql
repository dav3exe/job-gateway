-- Where each job came from, recorded instead of worked out from links a deletion clears (milestone M1-1a).
-- Only "website" may ever be copied to our server; anything unclear stays "unknown", on this computer.

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'unknown';

-- Private first, so a job that fits two rules is never "website".
UPDATE "JobPost" SET "origin" = 'chat' WHERE "messageId" IS NOT NULL OR "originMessageId" IS NOT NULL;
UPDATE "JobPost" SET "origin" = 'email' WHERE "origin" = 'unknown' AND ("emailAccountId" IS NOT NULL OR "createdBy" = 'gateway');
UPDATE "JobPost" SET "origin" = 'website' WHERE "origin" = 'unknown' AND "sourceId" IS NOT NULL;
