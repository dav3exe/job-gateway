-- Whether a paired browser shows the website's own notifications, so the desktop app does not repeat them.
ALTER TABLE "DashboardDevice" ADD COLUMN "pushOn" BOOLEAN NOT NULL DEFAULT false;
