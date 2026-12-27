-- A skill can be in up to three categories.
ALTER TABLE "skills" ADD COLUMN "categories" VARCHAR(40)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(40)[];
UPDATE "skills" SET "categories" = ARRAY["category"] WHERE "category" IS NOT NULL;
ALTER TABLE "skills" DROP COLUMN "category";
