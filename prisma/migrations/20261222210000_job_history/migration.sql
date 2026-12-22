-- What happened to each job and when, and how an application went (milestone O1).

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN "outcome" TEXT;
ALTER TABLE "JobPost" ADD COLUMN "outcomeAt" DATETIME;

-- CreateTable
CREATE TABLE "JobEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "jobId" TEXT,
    "type" TEXT NOT NULL,
    "from" TEXT,
    "to" TEXT,
    "by" TEXT,
    "at" DATETIME NOT NULL,
    "backfilled" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "chatId" TEXT,
    "sourceId" TEXT,
    "emailAccountId" TEXT,
    CONSTRAINT "JobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "JobPost" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "JobEvent_jobId_at_idx" ON "JobEvent"("jobId", "at");

-- CreateIndex
CREATE INDEX "JobEvent_type_at_idx" ON "JobEvent"("type", "at");

-- Jobs from before this: when each was found, then the status it has now. The steps in between were never kept,
-- and nor was who decided.
INSERT INTO "JobEvent" ("jobId", "type", "from", "to", "by", "at", "backfilled", "kind", "origin", "chatId", "sourceId", "emailAccountId")
SELECT j."id", 'found', NULL, CASE WHEN j."status" = 'duplicate' THEN 'duplicate' ELSE 'new' END, j."createdBy", j."createdAt", false,
       j."kind", j."origin", COALESCE(m."chatId", o."chatId"), j."sourceId", j."emailAccountId"
FROM "JobPost" j
LEFT JOIN "Message" m ON m."id" = j."messageId"
LEFT JOIN "Message" o ON o."id" = j."originMessageId"
ORDER BY j."createdAt";

INSERT INTO "JobEvent" ("jobId", "type", "from", "to", "by", "at", "backfilled", "kind", "origin", "chatId", "sourceId", "emailAccountId")
SELECT j."id", 'status', NULL, j."status", NULL, j."statusChangedAt", true,
       j."kind", j."origin", COALESCE(m."chatId", o."chatId"), j."sourceId", j."emailAccountId"
FROM "JobPost" j
LEFT JOIN "Message" m ON m."id" = j."messageId"
LEFT JOIN "Message" o ON o."id" = j."originMessageId"
WHERE j."status" NOT IN ('new', 'duplicate') AND j."statusChangedAt" IS NOT NULL
ORDER BY j."statusChangedAt";
