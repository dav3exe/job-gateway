-- Browsers paired with this gateway to use the hosted dashboard. Only a hash of each browser's secret is stored.

-- CreateTable
CREATE TABLE "DashboardDevice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "DashboardDevice_secretHash_key" ON "DashboardDevice"("secretHash");
