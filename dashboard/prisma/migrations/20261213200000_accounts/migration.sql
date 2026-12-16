-- Accounts for the hosted dashboard (AUTH_MODE=accounts): users, the gateways each paired with, and sign-in attempts for rate limits.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_gateways" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "gatewayId" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "pairedAt" TIMESTAMPTZ(3) NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saved_gateways_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_attempts" (
    "id" BIGSERIAL NOT NULL,
    "key" VARCHAR(300) NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "auth_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "saved_gateways_userId_lastSeenAt_idx" ON "saved_gateways"("userId", "lastSeenAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "saved_gateways_userId_gatewayId_key" ON "saved_gateways"("userId", "gatewayId");

-- CreateIndex
CREATE INDEX "auth_attempts_key_at_idx" ON "auth_attempts"("key", "at");

-- CreateIndex
CREATE INDEX "auth_attempts_at_idx" ON "auth_attempts"("at");

-- AddForeignKey
ALTER TABLE "saved_gateways" ADD CONSTRAINT "saved_gateways_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

