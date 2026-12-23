-- Replies to applications, found in the inboxes the owner allows (milestone O1-d).

-- CreateTable
CREATE TABLE "EmailReply" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fingerprint" TEXT NOT NULL,
    "emailAccountId" TEXT,
    "place" TEXT,
    "state" TEXT NOT NULL DEFAULT 'waiting',
    "fromName" TEXT,
    "fromAddress" TEXT,
    "subject" TEXT,
    "text" TEXT,
    "receivedAt" DATETIME NOT NULL,
    "candidates" JSONB NOT NULL,
    "jobId" TEXT,
    "result" TEXT,
    "foundAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" DATETIME,
    CONSTRAINT "EmailReply_emailAccountId_fkey" FOREIGN KEY ("emailAccountId") REFERENCES "EmailAccount" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "EmailReply_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "JobPost" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailReply_fingerprint_key" ON "EmailReply"("fingerprint");

-- CreateIndex
CREATE INDEX "EmailReply_state_receivedAt_idx" ON "EmailReply"("state", "receivedAt");

-- CreateIndex
CREATE INDEX "EmailReply_emailAccountId_state_idx" ON "EmailReply"("emailAccountId", "state");

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN "appliedWith" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "replyClues" JSONB;

-- AlterTable
ALTER TABLE "JobEvent" ADD COLUMN "replyId" TEXT REFERENCES "EmailReply" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: off until the owner turns it on.
ALTER TABLE "EmailAccount" ADD COLUMN "checkReplies" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EmailAccount" ADD COLUMN "repliesCheckedAt" DATETIME;
ALTER TABLE "EmailAccount" ADD COLUMN "repliesError" TEXT;
