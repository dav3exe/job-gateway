-- CreateTable
CREATE TABLE "Chat" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jid" TEXT NOT NULL,
    "altJid" TEXT,
    "type" TEXT NOT NULL,
    "name" TEXT,
    "monitored" BOOLEAN NOT NULL DEFAULT false,
    "role" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Message" (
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
    CONSTRAINT "Message_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuthState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Chat_jid_key" ON "Chat"("jid");

-- CreateIndex
CREATE UNIQUE INDEX "Chat_altJid_key" ON "Chat"("altJid");

-- CreateIndex
CREATE INDEX "Chat_monitored_idx" ON "Chat"("monitored");

-- CreateIndex
CREATE INDEX "Message_chatId_sentAt_id_idx" ON "Message"("chatId", "sentAt", "id");

-- CreateIndex
CREATE INDEX "Message_sentAt_id_idx" ON "Message"("sentAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Message_chatId_waMessageId_key" ON "Message"("chatId", "waMessageId");
