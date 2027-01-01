-- Whether answers from hiring services that name no company the owner applied to are read too. Only counts while the inbox
-- checks for replies, and is on unless the owner turns it off (Tolu, 1 Jan 2027).
ALTER TABLE "EmailAccount" ADD COLUMN "checkUnnamed" BOOLEAN NOT NULL DEFAULT true;
