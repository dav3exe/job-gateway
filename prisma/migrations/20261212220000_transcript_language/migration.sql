-- Voice notes in a language other than English are not transcribed; the detected language is kept.
-- Plain ADD COLUMN, so the running gateway's data is never copied.

-- AlterTable
ALTER TABLE "Message" ADD COLUMN "transcriptLanguage" TEXT;
