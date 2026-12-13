-- Google sign-in only (13 Dec 2026): no passwords, so no password hashes or sign-in attempts. Accounts made with a
-- password (unverified emails, from the few hours email sign-up was live) are removed with their saved gateways: they
-- cannot sign in any more, and must not be matched to a Google account by email.
DELETE FROM "users";

-- AlterTable
ALTER TABLE "users" DROP COLUMN "passwordHash",
ADD COLUMN     "googleSub" VARCHAR(255) NOT NULL;

-- DropTable
DROP TABLE "auth_attempts";

-- CreateIndex
CREATE UNIQUE INDEX "users_googleSub_key" ON "users"("googleSub");

