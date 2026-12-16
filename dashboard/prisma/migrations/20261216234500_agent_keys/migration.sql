-- The account's one agent key (its hash), and when the agent's last two runs began.
CREATE TABLE "agent_keys" (
    "userId" UUID NOT NULL,
    "keyHash" VARCHAR(64),
    "madeAt" TIMESTAMPTZ(3) NOT NULL,
    "runStartedAt" TIMESTAMPTZ(3),
    "previousRunStartedAt" TIMESTAMPTZ(3),

    CONSTRAINT "agent_keys_pkey" PRIMARY KEY ("userId")
);

CREATE UNIQUE INDEX "agent_keys_keyHash_key" ON "agent_keys"("keyHash");

ALTER TABLE "agent_keys" ADD CONSTRAINT "agent_keys_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
