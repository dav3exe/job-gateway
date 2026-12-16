-- Gateway-wide settings: how long messages are kept, and the last clean-up.

-- CreateTable
CREATE TABLE "GatewaySetting" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'self',
    "retentionDays" INTEGER,
    "lastSweepAt" DATETIME,
    "lastSweepMessages" INTEGER,
    "lastSweepFiles" INTEGER,
    "updatedAt" DATETIME NOT NULL
);

-- Gateways that already hold chats keep their current behaviour (retentionDays null follows the env file).
-- A gateway with no row is a new install and starts at 90 days (see RetentionSettingsService).
INSERT INTO "GatewaySetting" ("id", "updatedAt") SELECT 'self', CURRENT_TIMESTAMP WHERE EXISTS (SELECT 1 FROM "Chat");
