-- How an application went, and the job's steps, so the phone can record and show both (O1-c).
-- AlterTable
ALTER TABLE "website_jobs" ADD COLUMN     "history" JSONB,
ADD COLUMN     "outcome" VARCHAR(20),
ADD COLUMN     "outcomeAt" TIMESTAMPTZ(3);
