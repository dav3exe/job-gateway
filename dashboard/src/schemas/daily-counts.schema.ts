import { z } from 'zod';

const count = z.number().int().min(0).max(1_000_000);

/** What a gateway found since `since`, its owner's last daily run (null: they had none yet). Numbers only. */
export const dailyCountsSchema = z.strictObject({ since: z.iso.datetime().nullable(), found: count, waiting: count, applied: count });
export type DailyCounts = z.infer<typeof dailyCountsSchema>;

/** POST /api/daily-counts: empty to ask whether the owner wants the email, and from when to count. */
export const dailyCountsBodySchema = z.union([dailyCountsSchema, z.strictObject({}).transform(() => null)]);

/** As kept, with when it came. */
export const savedDailyCountsSchema = dailyCountsSchema.extend({ at: z.iso.datetime() });
