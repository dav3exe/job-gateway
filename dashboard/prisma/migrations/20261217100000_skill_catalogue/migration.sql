-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skill_versions" (
    "id" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "name" VARCHAR(80) NOT NULL,
    "summary" VARCHAR(160) NOT NULL,
    "whatItDoes" VARCHAR(1000) NOT NULL,
    "files" JSONB NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "sourceUrl" VARCHAR(2000),
    "sourceRef" VARCHAR(200),
    "author" VARCHAR(120),
    "licence" VARCHAR(80),
    "changes" VARCHAR(500),
    "permissionNote" VARCHAR(1000),
    "vettedBy" UUID,
    "vettedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "skill_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "skills_slug_key" ON "skills"("slug");

-- CreateIndex
CREATE INDEX "skill_versions_status_idx" ON "skill_versions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "skill_versions_skillId_version_key" ON "skill_versions"("skillId", "version");

-- AddForeignKey
ALTER TABLE "skill_versions" ADD CONSTRAINT "skill_versions_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Not in the Prisma schema, which cannot say it: a skill has one published version and one draft at most.
CREATE UNIQUE INDEX "skill_versions_one_published" ON "skill_versions"("skillId") WHERE "status" = 'published';
CREATE UNIQUE INDEX "skill_versions_one_draft" ON "skill_versions"("skillId") WHERE "status" = 'draft';
