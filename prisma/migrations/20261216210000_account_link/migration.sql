-- The website account this gateway's agent works for (milestone M1-A).

-- CreateTable
CREATE TABLE "AccountLink" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'self',
    "token" TEXT,
    "updatedAt" DATETIME NOT NULL
);
