-- How the owner likes things done: notes every connected agent reads (milestone P2).

-- CreateTable
CREATE TABLE "LearnedNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "text" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'everything',
    "status" TEXT NOT NULL DEFAULT 'kept',
    "createdBy" TEXT NOT NULL,
    "ownerSaid" TEXT,
    "agentName" TEXT,
    "replacedText" TEXT,
    "removedSaid" TEXT,
    "removedBy" TEXT,
    "seenAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "LearnedNote_status_changedAt_idx" ON "LearnedNote"("status", "changedAt");
