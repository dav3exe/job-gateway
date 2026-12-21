import { z } from 'zod';

/** What /api/agent-key answers, as the page reads it (services/agent-key.service.ts). */

/** The key's dates and runs; null while the account has no key. */
export const agentKeySchema = z
  .object({ madeAt: z.string(), lastRunAt: z.string().nullable(), runsPerDay: z.union([z.literal(1), z.literal(2)]), nextRunAt: z.string().nullable() })
  .nullable();
export type AgentKeyInfo = z.infer<typeof agentKeySchema>;

/** A new key, sent once. */
export const newAgentKeySchema = z.object({ key: z.string() });
