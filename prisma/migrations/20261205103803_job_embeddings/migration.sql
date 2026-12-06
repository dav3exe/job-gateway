-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN "embeddedAt" DATETIME;
ALTER TABLE "JobPost" ADD COLUMN "embedding" BLOB;

-- CreateIndex
CREATE INDEX "JobPost_embeddedAt_idx" ON "JobPost"("embeddedAt");
