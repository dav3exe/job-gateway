-- W1-4: the owner chooses per site whether the gateway helps with it, and the agent's last check keeps its counts.
ALTER TABLE "Source" ADD COLUMN "gatewayHelp" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Source" ADD COLUMN "lastReportedCount" INTEGER;
ALTER TABLE "Source" ADD COLUMN "lastPassedOverCount" INTEGER;
