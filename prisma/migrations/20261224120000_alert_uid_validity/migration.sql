-- The INBOX UIDVALIDITY the alert reader's lastUid belongs to, so a rebuilt mailbox starts its read again.
ALTER TABLE "EmailAccount" ADD COLUMN "lastUidValidity" TEXT;
