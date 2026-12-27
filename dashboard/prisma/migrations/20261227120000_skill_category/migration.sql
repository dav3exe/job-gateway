-- AlterTable
ALTER TABLE "skills" ADD COLUMN "category" VARCHAR(40);

-- The one skill published before categories.
UPDATE "skills" SET "category" = 'writing' WHERE "slug" = 'humanizer';
