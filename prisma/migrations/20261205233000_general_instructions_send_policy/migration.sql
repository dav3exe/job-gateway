-- Whether the agent may send itself or must draft for the owner's approval, per chat, website source and
-- platform (including the "general" row, which also holds the owner's general instructions). Null follows
-- the level above. Plain ADD COLUMN, so the running gateway's data is never copied.

-- AlterTable
ALTER TABLE "Chat" ADD COLUMN "sendPolicy" TEXT;

-- AlterTable
ALTER TABLE "Source" ADD COLUMN "sendPolicy" TEXT;

-- AlterTable
ALTER TABLE "PlatformSetting" ADD COLUMN "sendPolicy" TEXT;
