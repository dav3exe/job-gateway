-- Notifications (docs/plans/mobile.md, M1-5): email settings and what was told, and browsers that allow Web Push.
ALTER TABLE "users" ADD COLUMN "emailDrafts" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "emailDaily" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "draftsToldUpTo" TIMESTAMPTZ(3),
ADD COLUMN "draftNoticeAt" TIMESTAMPTZ(3),
ADD COLUMN "dailySentAt" TIMESTAMPTZ(3),
ADD COLUMN "testNoticeAt" TIMESTAMPTZ(3);

CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "endpoint" VARCHAR(2000) NOT NULL,
    "p256dh" VARCHAR(200) NOT NULL,
    "auth" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_userId_idx" ON "push_subscriptions"("userId");

ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
