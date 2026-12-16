-- What an agent entered in a website application form (milestone P1).

-- CreateTable
CREATE TABLE "ApplicationCapture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "draftVersion" INTEGER NOT NULL,
    "pageUrl" TEXT NOT NULL,
    "fields" JSONB NOT NULL,
    "fileName" TEXT,
    "mimetype" TEXT,
    "bytes" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ApplicationCapture_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "JobPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationCapture_jobId_stage_key" ON "ApplicationCapture"("jobId", "stage");
