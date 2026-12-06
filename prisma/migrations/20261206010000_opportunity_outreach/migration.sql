-- Outreach for opportunities and applications: a draft per job (the owner approves it before it is sent
-- when the send setting is draft), and for a lead recorded from one line of a digest, the message it came
-- from. Statuses contacted and replied need no column. Plain ADD COLUMN, so the running gateway's data is
-- never copied.

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN "originMessageId" TEXT CONSTRAINT "JobPost_originMessageId_fkey" REFERENCES "Message" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "JobPost" ADD COLUMN "draftChannel" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "draftTo" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "draftSubject" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "draftText" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "draftStatus" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "draftNote" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "draftVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "JobPost" ADD COLUMN "draftUpdatedAt" DATETIME;
ALTER TABLE "JobPost" ADD COLUMN "draftApprovedAt" DATETIME;
ALTER TABLE "JobPost" ADD COLUMN "draftSentAt" DATETIME;

-- CreateIndex
CREATE INDEX "JobPost_draftStatus_draftUpdatedAt_idx" ON "JobPost"("draftStatus", "draftUpdatedAt");

-- CreateIndex
CREATE INDEX "JobPost_originMessageId_idx" ON "JobPost"("originMessageId");
