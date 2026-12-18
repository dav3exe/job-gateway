-- Skills from the catalogue that the owner offered to their agent, or asked it to remove (milestone S2).

-- CreateTable
CREATE TABLE "SkillOffer" (
    "slug" TEXT NOT NULL PRIMARY KEY,
    "offerId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "installedVersion" INTEGER,
    "name" TEXT NOT NULL,
    "whatItDoes" TEXT NOT NULL,
    "files" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "note" TEXT,
    "offeredAt" DATETIME NOT NULL,
    "reportedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "SkillOffer_offerId_key" ON "SkillOffer"("offerId");
