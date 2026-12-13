-- This gateway's own id, made once; the hosted dashboard uses it to tell a user's gateways apart.

-- CreateTable
CREATE TABLE "GatewayIdentity" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'self',
    "gatewayId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "GatewayIdentity_gatewayId_key" ON "GatewayIdentity"("gatewayId");
