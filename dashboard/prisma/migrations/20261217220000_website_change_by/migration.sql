-- Who made a change on the copy: the owner, or their agent while the gateway was away.
ALTER TABLE "website_changes" ADD COLUMN "by" VARCHAR(10) NOT NULL DEFAULT 'owner';
