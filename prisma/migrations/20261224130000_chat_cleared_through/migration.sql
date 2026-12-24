-- How far the owner cleared a chat, so messages an app sends again after that are not stored a second time.
ALTER TABLE "Chat" ADD COLUMN "clearedThrough" DATETIME;
