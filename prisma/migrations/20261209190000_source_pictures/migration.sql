-- Pictures for watched chats and logos for job websites, saved on this computer and served to the owner only.
-- Plain ADD COLUMN, so the running gateway's data is never copied.

-- AlterTable
ALTER TABLE "Chat" ADD COLUMN "picturePath" TEXT;
ALTER TABLE "Chat" ADD COLUMN "pictureCheckedAt" DATETIME;
ALTER TABLE "Chat" ADD COLUMN "pictureUpdatedAt" DATETIME;
ALTER TABLE "Source" ADD COLUMN "logoPath" TEXT;
ALTER TABLE "Source" ADD COLUMN "logoCheckedAt" DATETIME;
ALTER TABLE "Source" ADD COLUMN "logoUpdatedAt" DATETIME;
