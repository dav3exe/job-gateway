import { z } from 'zod';
import {
  draftStatusSchema,
  instructionsSchema,
  jobKindSchema,
  jobStatusSchema,
  listingFields,
  paginationSchema,
  platformList,
  sendPolicySchema,
  updateSourceBodySchema,
  webUrlSchema,
} from '@/shared/website.schema';

/**
 * Where /api/v1 asks for something other than the gateway does. Everything else it accepts is the gateway's own
 * schema (shared/website.schema.ts).
 */

/** How often a site may be swept without a gateway, in hours (docs/plans/website-sweeps-and-storage.md). */
export const HOSTED_SWEEP_HOURS: readonly number[] = [12, 24];

/** Addresses are unique per account, and an index entry cannot be longer than this. */
const storedUrlSchema = webUrlSchema.refine((url) => url.length <= 2000, { error: 'That address is too long.' });

/** A listing found on a website. There are no chats here, so no messageId. */
export const createWebsiteJobSchema = z.strictObject({ ...listingFields, url: storedUrlSchema, description: listingFields.description.unwrap() });
export type CreateWebsiteJob = z.infer<typeof createWebsiteJobSchema>;

export const listWebsiteJobsSchema = z.object({
  status: jobStatusSchema.optional(),
  /** Accepted so the same call works here and on a gateway; every job here is from a website. */
  platform: platformList(['whatsapp', 'telegram', 'web', 'email']).optional(),
  sourceId: z.string().min(1).max(64).optional(),
  kind: jobKindSchema.optional(),
  draft: draftStatusSchema.optional(),
  sort: z.enum(['created', 'decided']).default('created'),
  ...paginationSchema,
});
export type ListWebsiteJobs = z.infer<typeof listWebsiteJobsSchema>;

export const createWebsiteSourceSchema = z.strictObject({
  url: storedUrlSchema,
  name: z.string().trim().min(1).max(100).optional(),
  searchFor: z.string().trim().max(1000).optional(),
});
export type CreateWebsiteSource = z.infer<typeof createWebsiteSourceSchema>;

export const updateWebsiteSourceSchema = updateSourceBodySchema.refine(
  ({ sweepEveryHours }) => sweepEveryHours === undefined || HOSTED_SWEEP_HOURS.includes(sweepEveryHours),
  { error: 'Without a gateway a site can be swept every 12 or 24 hours. Install the gateway to sweep more often.' },
);

/** Only these levels exist without a gateway: everything, and all websites. */
export const instructionTargetParamSchema = z.object({
  platform: z.enum(['general', 'web'], { error: 'Without a gateway only general and web instructions can be set.' }),
});
export type WebsiteInstructionTarget = z.infer<typeof instructionTargetParamSchema>['platform'];

export const updateInstructionsSchema = z.strictObject({ instructions: instructionsSchema, sendPolicy: sendPolicySchema.nullable().optional() });
