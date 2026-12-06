-- CreateTable
CREATE TABLE "Source" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL DEFAULT 'website',
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "searchFor" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "lastCheckedAt" DATETIME,
    "lastCheckNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_JobPost" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT,
    "sourceId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'gateway',
    "url" TEXT,
    "text" TEXT,
    "postedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'new',
    "dedupeKey" TEXT NOT NULL,
    "duplicateOfId" TEXT,
    "note" TEXT,
    "extracted" JSONB,
    "statusChangedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JobPost_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JobPost_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_JobPost" ("createdAt", "dedupeKey", "duplicateOfId", "extracted", "id", "messageId", "note", "status", "statusChangedAt", "updatedAt") SELECT "createdAt", "dedupeKey", "duplicateOfId", "extracted", "id", "messageId", "note", "status", "statusChangedAt", "updatedAt" FROM "JobPost";
DROP TABLE "JobPost";
ALTER TABLE "new_JobPost" RENAME TO "JobPost";
CREATE UNIQUE INDEX "JobPost_messageId_key" ON "JobPost"("messageId");
CREATE UNIQUE INDEX "JobPost_url_key" ON "JobPost"("url");
CREATE INDEX "JobPost_status_createdAt_id_idx" ON "JobPost"("status", "createdAt", "id");
CREATE INDEX "JobPost_dedupeKey_idx" ON "JobPost"("dedupeKey");
CREATE INDEX "JobPost_sourceId_idx" ON "JobPost"("sourceId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "Source_url_key" ON "Source"("url");

-- CreateIndex
CREATE INDEX "Source_enabled_createdAt_id_idx" ON "Source"("enabled", "createdAt", "id");
