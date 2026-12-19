-- CreateTable
CREATE TABLE "skill_suggestions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "sourceUrl" VARCHAR(2000) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'new',
    "adminNote" VARCHAR(300),
    "skillId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "skill_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "skill_suggestions_userId_createdAt_idx" ON "skill_suggestions"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "skill_suggestions_status_createdAt_id_idx" ON "skill_suggestions"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "skill_suggestions_skillId_idx" ON "skill_suggestions"("skillId");

-- CreateIndex
CREATE UNIQUE INDEX "skill_suggestions_userId_sourceUrl_key" ON "skill_suggestions"("userId", "sourceUrl");

-- AddForeignKey
ALTER TABLE "skill_suggestions" ADD CONSTRAINT "skill_suggestions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_suggestions" ADD CONSTRAINT "skill_suggestions_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "skills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

