import { z } from 'zod';

/** GET /api/agent-key: the account's key by its dates (never the key), or null when there is none. */
export const agentKeySchema = z.object({
  data: z.object({ madeAt: z.string(), lastRunAt: z.string().nullable(), runsPerDay: z.union([z.literal(1), z.literal(2)]), nextRunAt: z.string().nullable() }).nullable(),
});

/** POST /api/agent-key: the new key, returned this once. */
export const newAgentKeySchema = z.object({ data: z.object({ key: z.string() }) });

export const apiErrorSchema = z.object({ message: z.string() });
