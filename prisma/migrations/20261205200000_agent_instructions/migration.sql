-- Agent instructions per chat, per website source and per platform; job kind (job | opportunity) with a contact.
-- Plain ADD COLUMN instead of a table rebuild, so the running gateway's data is never copied.

-- AlterTable
ALTER TABLE "Chat" ADD COLUMN "instructions" TEXT;

-- AlterTable
ALTER TABLE "Source" ADD COLUMN "instructions" TEXT;

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'job';
ALTER TABLE "JobPost" ADD COLUMN "contact" TEXT;

-- CreateIndex
CREATE INDEX "JobPost_kind_status_createdAt_idx" ON "JobPost"("kind", "status", "createdAt");

-- CreateTable
CREATE TABLE "PlatformSetting" (
    "platform" TEXT NOT NULL PRIMARY KEY,
    "instructions" TEXT,
    "updatedAt" DATETIME NOT NULL
);
