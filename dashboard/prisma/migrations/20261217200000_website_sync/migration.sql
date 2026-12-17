-- A gateway keeps a copy of its website jobs here (M1-4): its sync key, when it last synced, and what the owner did
-- on the copy that the gateway still has to do.
ALTER TABLE "saved_gateways" ADD COLUMN "syncKeyHash" VARCHAR(64),
ADD COLUMN "syncStartedAt" TIMESTAMPTZ(3),
ADD COLUMN "syncedAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "saved_gateways_syncKeyHash_key" ON "saved_gateways"("syncKeyHash");
-- One gateway per account holds the data, or two would overwrite each other's copy. Prisma cannot express this index.
CREATE UNIQUE INDEX "saved_gateways_one_copy" ON "saved_gateways"("userId") WHERE "syncKeyHash" IS NOT NULL;

CREATE TABLE "website_changes" (
    "id" VARCHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" JSONB NOT NULL,
    "refused" VARCHAR(500),

    CONSTRAINT "website_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "website_changes_userId_at_id_idx" ON "website_changes"("userId", "at", "id");

ALTER TABLE "website_changes" ADD CONSTRAINT "website_changes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
