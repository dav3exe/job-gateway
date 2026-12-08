-- Sweep schedule for website sources: column-only, no table rebuild.
ALTER TABLE "Source" ADD COLUMN "sweepEveryHours" INTEGER NOT NULL DEFAULT 6;
ALTER TABLE "Source" ADD COLUMN "sweepRequestedAt" DATETIME;
ALTER TABLE "Source" ADD COLUMN "needsOwner" BOOLEAN NOT NULL DEFAULT false;
