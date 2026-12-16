import { z } from 'zod';

/** Mirrors the gateway's RetentionStatusDto (GET /api/settings/retention). */
export const retentionStatusSchema = z.object({
  /** Days messages are kept; 0 means they are never deleted. */
  days: z.number().int().min(0),
  /** env: still the gateway's RETENTION_DAYS, not chosen here yet. */
  source: z.enum(['dashboard', 'env']),
  choices: z.array(z.number().int().min(0)),
  keepsJobStatuses: z.array(z.string()),
  lastSweep: z.object({ at: z.string(), messages: z.number(), files: z.number() }).nullable(),
  nextSweepAt: z.string().nullable(),
  running: z.boolean(),
});
export type RetentionStatus = z.infer<typeof retentionStatusSchema>;

/** What saving a window would delete straight away. */
export const retentionPreviewSchema = z.object({ messages: z.number(), files: z.number() });
export type RetentionPreview = z.infer<typeof retentionPreviewSchema>;
