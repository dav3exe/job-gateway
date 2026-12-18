-- Screenshots of filled application forms on our server (docs/plans/mobile.md, M1-1): where each is kept in the
-- private Blob store, and the month's upload count for all accounts.
ALTER TABLE "website_captures" ADD COLUMN "screenshotPath" VARCHAR(300),
ADD COLUMN "screenshotType" VARCHAR(20),
ADD COLUMN "screenshotBytes" INTEGER,
ADD COLUMN "screenshotAt" TIMESTAMPTZ(3);

CREATE INDEX "website_captures_screenshotAt_idx" ON "website_captures"("screenshotAt");

CREATE TABLE "blob_usage" (
    "month" VARCHAR(7) NOT NULL,
    "uploads" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "blob_usage_pkey" PRIMARY KEY ("month")
);
