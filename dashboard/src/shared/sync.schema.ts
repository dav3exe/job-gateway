// Copied from src/schemas/sync.schema.ts by scripts/copy-shared.mjs. Edit it there.
import { z } from 'zod';
import { SWEEP_HOURS } from './sweep';
import {
  approveDraftBodySchema,
  captureBodySchema,
  captureFieldSchema,
  captureStageSchema,
  createSourceBodySchema,
  draftChannelSchema,
  draftStatusSchema,
  instructionsSchema,
  jobKindSchema,
  jobOutcomeSchema,
  jobStatusSchema,
  listingFields,
  markDraftSentBodySchema,
  requestDraftChangesBodySchema,
  saveDraftBodySchema,
  sendPolicySchema,
  sourceCheckBodySchema,
  updateJobBodySchema,
  webUrlSchema,
} from './website.schema';

/**
 * What a gateway and the hosted site tell each other about website jobs (docs/plans/mobile.md, M1-4). The gateway
 * holds the data and the site keeps a copy. Records are matched by web address, never by id. The hosted site uses
 * the same file (dashboard/scripts/copy-shared.mjs).
 */

const time = z.iso.datetime({ offset: true });
const createdBySchema = z.enum(['owner', 'agent']);

export const syncSiteSchema = z.object({
  url: webUrlSchema,
  name: z.string().min(1).max(255),
  searchFor: z.string().max(1000).nullable(),
  instructions: instructionsSchema,
  sendPolicy: sendPolicySchema.nullable(),
  enabled: z.boolean(),
  createdBy: createdBySchema,
  lastCheckedAt: time.nullable(),
  lastCheckNote: z.string().max(1000).nullable(),
  sweepEveryHours: z.number().int().refine((hours) => (SWEEP_HOURS as readonly number[]).includes(hours)),
  sweepRequestedAt: time.nullable(),
  needsOwner: z.boolean(),
  createdAt: time,
  updatedAt: time,
});
export type SyncSite = z.infer<typeof syncSiteSchema>;

/** Only these two levels ever travel: instructions for chats, inboxes and the other apps stay on the gateway. */
export const syncTargetSchema = z.enum(['general', 'web']);
export const SYNC_TARGETS = syncTargetSchema.options;

export const syncInstructionSchema = z.object({
  target: syncTargetSchema,
  instructions: instructionsSchema,
  sendPolicy: sendPolicySchema.nullable(),
  updatedAt: time,
});
export type SyncInstruction = z.infer<typeof syncInstructionSchema>;

export const syncDraftSchema = z.object({
  channel: draftChannelSchema,
  to: z.string().max(500).nullable(),
  subject: z.string().max(300).nullable(),
  text: z.string().max(10_000),
  status: draftStatusSchema,
  note: z.string().max(2000).nullable(),
  checks: z.array(z.record(z.string(), z.unknown())).max(200),
  version: z.number().int().min(1),
  updatedAt: time.nullable(),
  approvedAt: time.nullable(),
  sentAt: time.nullable(),
});

/** At most this many steps of a job's history travel, the newest. */
export const SYNC_STEPS = 50;

/**
 * One step in a job's history. fromEmail says an employer's email told the agent; who sent it and what it said stay
 * on the computer.
 */
export const syncStepSchema = z.object({
  type: z.enum(['found', 'status', 'outcome']),
  from: z.string().max(20).nullable(),
  to: z.string().max(20).nullable(),
  by: z.enum(['owner', 'agent', 'gateway']).nullable(),
  at: time,
  backfilled: z.boolean().default(false),
  fromEmail: z.boolean().default(false),
});
export type SyncStep = z.infer<typeof syncStepSchema>;

export const syncJobSchema = z.object({
  url: webUrlSchema,
  siteUrl: webUrlSchema.nullable(),
  createdBy: createdBySchema,
  kind: jobKindSchema,
  contact: z.string().max(500).nullable(),
  text: z.string().max(20_000),
  postedAt: time.nullable(),
  status: jobStatusSchema,
  statusChangedAt: time.nullable(),
  note: z.string().max(2000).nullable(),
  extracted: z.record(z.string(), z.unknown()).nullable(),
  dedupeKey: z.string().min(1).max(64),
  /** The website job it repeats; null when that one is private, so nothing about it is told. */
  duplicateOfUrl: webUrlSchema.nullable(),
  createdAt: time,
  /** Missing from a side that does not know outcomes yet, which must not read as "no answer". */
  outcome: jobOutcomeSchema.nullable().optional(),
  outcomeAt: time.nullable().optional(),
  history: z.array(syncStepSchema).max(SYNC_STEPS).optional(),
  draft: syncDraftSchema.nullable(),
  /** What the agent entered in the site's form. Screenshots stay on the gateway. */
  captures: z.array(z.object({ stage: captureStageSchema, draftVersion: z.number().int(), pageUrl: z.string().max(2000), fields: z.array(captureFieldSchema).max(100) })).max(2),
});
export type SyncJob = z.infer<typeof syncJobSchema>;

/**
 * One thing done on the copy, for the gateway to do too: by the owner, or by their agent while the gateway was away.
 * The gateway runs each through the service its own dashboard and agent use, so every rule (an old draft version, a
 * must-fix finding) holds.
 */
const updateJobChange = z.object({
  kind: z.literal('job.update'),
  url: webUrlSchema,
  body: z.object({
    status: jobStatusSchema.exclude(['duplicate']).optional(),
    note: z.string().max(2000).nullable().optional(),
    kind: jobKindSchema.optional(),
    contact: z.string().max(500).nullable().optional(),
    extracted: updateJobBodySchema.shape.extracted,
  }),
});
const siteSettings = z.object({
  name: z.string().min(1).max(100).optional(),
  searchFor: z.string().max(1000).nullable().optional(),
  enabled: z.boolean().optional(),
  instructions: instructionsSchema.optional(),
  sendPolicy: sendPolicySchema.nullable().optional(),
  sweepEveryHours: syncSiteSchema.shape.sweepEveryHours.optional(),
});
/** A listing the agent found, without the site's id, which means nothing to the gateway. */
const reportedListing = z.object(listingFields).omit({ sourceId: true }).extend({ description: listingFields.description.unwrap(), postedAt: time.optional() });

export const syncActionSchema = z.discriminatedUnion('kind', [
  updateJobChange,
  z.object({ kind: z.literal('job.outcome'), url: webUrlSchema, body: z.object({ outcome: jobOutcomeSchema.nullable(), at: time.optional() }) }),
  z.object({ kind: z.literal('draft.approve'), url: webUrlSchema, body: approveDraftBodySchema }),
  z.object({ kind: z.literal('draft.changes'), url: webUrlSchema, body: requestDraftChangesBodySchema }),
  // Only an agent does these.
  z.object({ kind: z.literal('job.report'), url: webUrlSchema, siteUrl: webUrlSchema.nullable(), body: reportedListing }),
  z.object({ kind: z.literal('draft.save'), url: webUrlSchema, body: saveDraftBodySchema }),
  z.object({ kind: z.literal('draft.form'), url: webUrlSchema, body: captureBodySchema }),
  z.object({ kind: z.literal('draft.sent'), url: webUrlSchema, body: markDraftSentBodySchema }),
  z.object({ kind: z.literal('site.check'), url: webUrlSchema, body: sourceCheckBodySchema }),
  z.object({ kind: z.literal('site.add'), url: webUrlSchema, body: createSourceBodySchema }),
  z.object({ kind: z.literal('site.update'), url: webUrlSchema, body: siteSettings }),
  z.object({ kind: z.literal('site.sweep'), url: webUrlSchema }),
  z.object({ kind: z.literal('site.remove'), url: webUrlSchema }),
  z.object({ kind: z.literal('instructions'), target: syncTargetSchema, body: z.object({ instructions: instructionsSchema, sendPolicy: sendPolicySchema.nullable().optional() }) }),
]);
export type SyncAction = z.infer<typeof syncActionSchema>;

export const syncChangeSchema = z.object({ id: z.string().min(1).max(64), at: time, by: createdBySchema.default('owner'), action: syncActionSchema });
export type SyncChange = z.infer<typeof syncChangeSchema>;

/** What became of a change: a refused one says why, for the owner to read on the copy. */
export const syncHandledSchema = z.object({ id: z.string().min(1).max(64), refused: z.string().max(500).nullable() });
export type SyncHandled = z.infer<typeof syncHandledSchema>;

/** At most this many records or characters in one request; one very long record may go over, up to the site's limit. */
export const SYNC_BATCH = 50;
export const SYNC_BATCH_CHARS = 1_000_000;

/** The gateway's batch. The first of a sync carries every site, so removed ones go; the last one says so. */
export const syncPushSchema = z.object({
  handled: z.array(syncHandledSchema).max(500).default([]),
  base: z
    .object({
      sites: z.array(syncSiteSchema).max(500),
      instructions: z.array(syncInstructionSchema).max(SYNC_TARGETS.length),
    })
    .optional(),
  jobs: z.array(syncJobSchema).max(SYNC_BATCH).default([]),
  last: z.boolean(),
});
export type SyncPush = z.input<typeof syncPushSchema>;

/** The changes waiting for the gateway, oldest first. */
export const syncPullSchema = z.object({
  // The action is checked one by one, so one the gateway's version does not know cannot hold up the rest.
  changes: z.array(syncChangeSchema.extend({ action: z.unknown() })),
  firstSyncDone: z.boolean(),
  /** More than fitted in one answer: ask again straight after this sync. */
  more: z.boolean().default(false),
  /** Some are kept back because the agent may be sending those applications right now: ask again in a few minutes. */
  held: z.boolean().default(false),
});
export type SyncPull = z.infer<typeof syncPullSchema>;

/** The first sync: everything the site holds, a page at a time. */
export const syncExportSchema = z.object({
  sites: z.array(syncSiteSchema),
  instructions: z.array(syncInstructionSchema),
  jobs: z.array(syncJobSchema),
  nextCursor: z.string().nullable(),
});
export type SyncExport = z.infer<typeof syncExportSchema>;

/** What the copy holds after a batch, which the first sync compares with what it sent. */
export const syncPushedSchema = z.object({ sites: z.number().int(), jobs: z.number().int(), syncedAt: time.nullable() });
