import { z } from 'zod';

/** What the website's GET /api/notices may answer. Anything longer or odder is refused whole, and nothing changes. */
export const websiteNoticesSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.uuid(),
        title: z.string().min(1).max(100),
        body: z.string().min(1).max(1000),
        postedAt: z.iso.datetime(),
        expiresAt: z.iso.datetime().nullable(),
      }),
    )
    .max(20),
});

export const noticeParamSchema = z.object({ id: z.uuid() });
