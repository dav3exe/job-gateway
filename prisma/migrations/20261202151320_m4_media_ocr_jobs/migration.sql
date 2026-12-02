-- CreateTable
CREATE TABLE "JobPost" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "dedupeKey" TEXT NOT NULL,
    "duplicateOfId" TEXT,
    "note" TEXT,
    "extracted" JSONB,
    "statusChangedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JobPost_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "waMessageId" TEXT NOT NULL,
    "senderJid" TEXT,
    "senderAltJid" TEXT,
    "fromMe" BOOLEAN NOT NULL,
    "type" TEXT NOT NULL,
    "text" TEXT,
    "isForwarded" BOOLEAN NOT NULL DEFAULT false,
    "quotedWaMessageId" TEXT,
    "sentAt" DATETIME NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origin" TEXT NOT NULL,
    "editedAt" DATETIME,
    "deletedAt" DATETIME,
    "media" JSONB,
    "processingStatus" TEXT NOT NULL DEFAULT 'none',
    "mediaHandle" TEXT,
    "mediaStatus" TEXT NOT NULL DEFAULT 'none',
    "mediaPath" TEXT,
    "mediaError" TEXT,
    "ocrText" TEXT,
    "ocrStatus" TEXT NOT NULL DEFAULT 'none',
    CONSTRAINT "Message_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Message" ("chatId", "deletedAt", "editedAt", "fromMe", "id", "isForwarded", "media", "origin", "processingStatus", "quotedWaMessageId", "receivedAt", "senderAltJid", "senderJid", "sentAt", "text", "type", "waMessageId") SELECT "chatId", "deletedAt", "editedAt", "fromMe", "id", "isForwarded", "media", "origin", "processingStatus", "quotedWaMessageId", "receivedAt", "senderAltJid", "senderJid", "sentAt", "text", "type", "waMessageId" FROM "Message";
DROP TABLE "Message";
ALTER TABLE "new_Message" RENAME TO "Message";
CREATE INDEX "Message_chatId_sentAt_id_idx" ON "Message"("chatId", "sentAt", "id");
CREATE INDEX "Message_sentAt_id_idx" ON "Message"("sentAt", "id");
CREATE INDEX "Message_mediaStatus_idx" ON "Message"("mediaStatus");
CREATE INDEX "Message_ocrStatus_idx" ON "Message"("ocrStatus");
CREATE UNIQUE INDEX "Message_chatId_waMessageId_key" ON "Message"("chatId", "waMessageId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "JobPost_messageId_key" ON "JobPost"("messageId");

-- CreateIndex
CREATE INDEX "JobPost_status_createdAt_id_idx" ON "JobPost"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "JobPost_dedupeKey_idx" ON "JobPost"("dedupeKey");
