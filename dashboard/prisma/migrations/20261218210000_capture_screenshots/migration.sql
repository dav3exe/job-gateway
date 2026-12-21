-- Screenshots of filled application forms on our server (docs/plans/mobile.md, M1-1): where each is kept in the
-- private Blob store, the month's upload count for all accounts, and each account's count for the day.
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

CREATE TABLE "screenshot_days" (
    "userId" UUID NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "uploads" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "screenshot_days_pkey" PRIMARY KEY ("userId","day")
);

ALTER TABLE "screenshot_days" ADD CONSTRAINT "screenshot_days_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
