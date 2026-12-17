-- The copy of website jobs kept in the owner's website account, for their phone (milestone M1-4).

-- CreateTable
CREATE TABLE "WebsiteSync" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'self',
    "key" TEXT,
    "syncedAt" DATETIME,
    "pushedAt" DATETIME,
    "flag" TEXT,
    "handled" JSONB,
    "updatedAt" DATETIME NOT NULL
);
