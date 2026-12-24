-- "Sign out of all devices": sessions signed before this time no longer count.
-- AlterTable
ALTER TABLE "users" ADD COLUMN     "signedOutAt" TIMESTAMPTZ(3);
