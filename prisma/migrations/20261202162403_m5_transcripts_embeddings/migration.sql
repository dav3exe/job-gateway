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
    "transcript" TEXT,
    "transcriptStatus" TEXT NOT NULL DEFAULT 'none',
    "embedding" BLOB,
    "embeddedAt" DATETIME,
    CONSTRAINT "Message_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Message" ("chatId", "deletedAt", "editedAt", "fromMe", "id", "isForwarded", "media", "mediaError", "mediaHandle", "mediaPath", "mediaStatus", "ocrStatus", "ocrText", "origin", "processingStatus", "quotedWaMessageId", "receivedAt", "senderAltJid", "senderJid", "sentAt", "text", "type", "waMessageId") SELECT "chatId", "deletedAt", "editedAt", "fromMe", "id", "isForwarded", "media", "mediaError", "mediaHandle", "mediaPath", "mediaStatus", "ocrStatus", "ocrText", "origin", "processingStatus", "quotedWaMessageId", "receivedAt", "senderAltJid", "senderJid", "sentAt", "text", "type", "waMessageId" FROM "Message";
DROP TABLE "Message";
ALTER TABLE "new_Message" RENAME TO "Message";
CREATE INDEX "Message_chatId_sentAt_id_idx" ON "Message"("chatId", "sentAt", "id");
CREATE INDEX "Message_sentAt_id_idx" ON "Message"("sentAt", "id");
CREATE INDEX "Message_mediaStatus_idx" ON "Message"("mediaStatus");
CREATE INDEX "Message_ocrStatus_idx" ON "Message"("ocrStatus");
CREATE INDEX "Message_transcriptStatus_idx" ON "Message"("transcriptStatus");
CREATE INDEX "Message_embeddedAt_idx" ON "Message"("embeddedAt");
CREATE UNIQUE INDEX "Message_chatId_waMessageId_key" ON "Message"("chatId", "waMessageId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
