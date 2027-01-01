-- What a gateway found since its owner's last daily email: three numbers, for that email only.
ALTER TABLE "saved_gateways" ADD COLUMN "dailyCounts" JSONB;
