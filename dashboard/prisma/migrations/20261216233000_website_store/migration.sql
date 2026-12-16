-- Website jobs, sites, drafts, form captures and instructions for owners without a gateway (milestone M1-1c).

-- CreateTable
CREATE TABLE "website_sources" (
    "id" VARCHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "url" VARCHAR(2000) NOT NULL,
    "searchFor" VARCHAR(1000),
    "instructions" TEXT,
    "sendPolicy" VARCHAR(10),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" VARCHAR(10) NOT NULL,
    "lastCheckedAt" TIMESTAMPTZ(3),
    "lastCheckNote" VARCHAR(1000),
    "sweepEveryHours" INTEGER NOT NULL DEFAULT 24,
    "sweepRequestedAt" TIMESTAMPTZ(3),
    "needsOwner" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "website_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_jobs" (
    "id" VARCHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "sourceId" VARCHAR(64),
    "createdBy" VARCHAR(10) NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'job',
    "contact" VARCHAR(500),
    "url" VARCHAR(2000) NOT NULL,
    "text" TEXT NOT NULL,
    "postedAt" TIMESTAMPTZ(3),
    "status" VARCHAR(20) NOT NULL DEFAULT 'new',
    "dedupeKey" VARCHAR(64) NOT NULL,
    "duplicateOfId" VARCHAR(64),
    "note" VARCHAR(2000),
    "extracted" JSONB,
    "statusChangedAt" TIMESTAMPTZ(3),
    "draftChannel" VARCHAR(20),
    "draftTo" VARCHAR(500),
    "draftSubject" VARCHAR(300),
    "draftText" TEXT,
    "draftStatus" VARCHAR(20),
    "draftNote" VARCHAR(2000),
    "draftChecks" JSONB,
    "draftVersion" INTEGER NOT NULL DEFAULT 0,
    "draftUpdatedAt" TIMESTAMPTZ(3),
    "draftApprovedAt" TIMESTAMPTZ(3),
    "draftSentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "website_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_captures" (
    "id" VARCHAR(64) NOT NULL,
    "jobId" VARCHAR(64) NOT NULL,
    "stage" VARCHAR(20) NOT NULL,
    "draftVersion" INTEGER NOT NULL,
    "pageUrl" TEXT NOT NULL,
    "fields" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "website_captures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_instructions" (
    "userId" UUID NOT NULL,
    "target" VARCHAR(20) NOT NULL,
    "instructions" TEXT,
    "sendPolicy" VARCHAR(10),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "website_instructions_pkey" PRIMARY KEY ("userId","target")
);

-- CreateIndex
CREATE INDEX "website_sources_userId_createdAt_id_idx" ON "website_sources"("userId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "website_sources_userId_url_key" ON "website_sources"("userId", "url");

-- CreateIndex
CREATE INDEX "website_jobs_userId_createdAt_id_idx" ON "website_jobs"("userId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "website_jobs_userId_statusChangedAt_id_idx" ON "website_jobs"("userId", "statusChangedAt", "id");

-- CreateIndex
CREATE INDEX "website_jobs_userId_draftStatus_idx" ON "website_jobs"("userId", "draftStatus");

-- CreateIndex
CREATE INDEX "website_jobs_userId_dedupeKey_idx" ON "website_jobs"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "website_jobs_sourceId_idx" ON "website_jobs"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "website_jobs_userId_url_key" ON "website_jobs"("userId", "url");

-- CreateIndex
CREATE UNIQUE INDEX "website_captures_jobId_stage_key" ON "website_captures"("jobId", "stage");

-- AddForeignKey
ALTER TABLE "website_sources" ADD CONSTRAINT "website_sources_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_jobs" ADD CONSTRAINT "website_jobs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_jobs" ADD CONSTRAINT "website_jobs_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "website_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_captures" ADD CONSTRAINT "website_captures_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "website_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_instructions" ADD CONSTRAINT "website_instructions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

