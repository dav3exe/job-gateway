-- For the dashboard redesign: instructions and a send setting per alert inbox, the inbox each email job came
-- from, and each chat's newest message time (so the chat list can sort by it). Plain ADD COLUMN, so the running
-- gateway's data is never copied. Email jobs stored before this have no inbox and follow the Alert emails level.

-- AlterTable
ALTER TABLE "Chat" ADD COLUMN "lastMessageAt" DATETIME;
ALTER TABLE "EmailAccount" ADD COLUMN "instructions" TEXT;
ALTER TABLE "EmailAccount" ADD COLUMN "sendPolicy" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "emailAccountId" TEXT CONSTRAINT "JobPost_emailAccountId_fkey" REFERENCES "EmailAccount" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Fill in the newest message time of chats that already have messages.
UPDATE "Chat" SET "lastMessageAt" = (SELECT MAX("sentAt") FROM "Message" WHERE "Message"."chatId" = "Chat"."id");

-- CreateIndex
CREATE INDEX "Chat_lastMessageAt_idx" ON "Chat"("lastMessageAt");

-- CreateIndex
CREATE INDEX "JobPost_emailAccountId_idx" ON "JobPost"("emailAccountId");
