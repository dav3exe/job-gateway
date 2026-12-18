-- The gateway reads job websites that publish a jobs feed itself, and keeps what it read (milestone W1-1).

-- AlterTable
ALTER TABLE "Source" ADD COLUMN "collectedAt" DATETIME;
ALTER TABLE "Source" ADD COLUMN "collectFailed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Source" ADD COLUMN "collectNote" TEXT;

-- CreateTable
CREATE TABLE "SourceListing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "urlKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT,
    "location" TEXT,
    "description" TEXT NOT NULL,
    "postedAt" DATETIME,
    "contentHash" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'new',
    "jobId" TEXT,
    "firstSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME,
    CONSTRAINT "SourceListing_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "SourceListing_sourceId_urlKey_key" ON "SourceListing"("sourceId", "urlKey");

-- CreateIndex
CREATE INDEX "SourceListing_state_firstSeenAt_idx" ON "SourceListing"("state", "firstSeenAt");
