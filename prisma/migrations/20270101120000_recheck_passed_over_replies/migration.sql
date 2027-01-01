-- Company names now match with or without their spaces, so emails passed over before are worth another look. Only
-- fingerprints are deleted here: nothing else was kept of these emails.
DELETE FROM "EmailReply" WHERE "state" = 'ignored';
