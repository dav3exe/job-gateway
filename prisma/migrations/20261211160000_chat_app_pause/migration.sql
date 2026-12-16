-- The owner can pause reading WhatsApp or Telegram from the dashboard (the device stays linked).
ALTER TABLE "PlatformSetting" ADD COLUMN "pausedAt" DATETIME;
