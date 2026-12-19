-- W1-3: the agent's saved route per site, and listings it passed over on sites it sweeps itself.
ALTER TABLE "Source" ADD COLUMN "sweepRoute" TEXT;

-- CreateTable
CREATE TABLE "SeenListing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "urlKey" TEXT NOT NULL,
    "title" TEXT,
    "seenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SeenListing_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SeenListing_seenAt_idx" ON "SeenListing"("seenAt");

-- CreateIndex
CREATE UNIQUE INDEX "SeenListing_sourceId_urlKey_key" ON "SeenListing"("sourceId", "urlKey");
