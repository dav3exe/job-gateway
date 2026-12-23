import { z } from 'zod';

/** Field names match the User and SavedGateway models (prisma/schema.prisma). */

/** Why a Google sign-in came back to /login (`?error=`), and what the page says about it. */
export const SIGN_IN_ERRORS = {
  cancelled: 'Sign-in was cancelled. Try again when you are ready.',
  expired: 'That sign-in took too long or was started in another tab. Try again.',
  google: 'Google could not confirm who you are. Try again, with an account whose email Google has verified.',
  email_in_use: 'Another account here already uses this email.',
  setup: 'Google sign-in is not set up on this dashboard yet.',
  failed: 'Something went wrong on our side. Try again in a minute.',
} as const;

export type SignInError = keyof typeof SIGN_IN_ERRORS;

export const signInErrorSchema = z.enum(Object.keys(SIGN_IN_ERRORS) as [SignInError, ...SignInError[]]);

/** GET /api/account. */
export const accountSchema = z.object({ email: z.string() });
export type AccountDto = z.infer<typeof accountSchema>;

/** DELETE /api/account: the word the owner typed, so nothing deletes an account by accident. */
export const deleteAccountSchema = z.strictObject({ confirm: z.literal('DELETE', { error: 'Type DELETE to confirm.' }) });

/** POST /api/gateways: what a browser reports after pairing with (or reaching) a gateway. */
export const recordGatewaySchema = z.strictObject({
  gatewayId: z.string().regex(/^gw_[0-9a-f-]{36}$/, { error: 'Not a gateway id.' }),
  name: z.string().trim().min(1).max(100),
  /** The gateway is not linked to an account yet: answer with a token for it as well (`accountLink`). */
  link: z.boolean().default(false),
});

export type RecordGatewayInput = z.infer<typeof recordGatewaySchema>;

export const gatewayIdParamSchema = z.object({ id: z.uuid({ error: 'Not a saved gateway.' }) });

/** One of the user's gateways, as the API returns it. */
export const savedGatewaySchema = z.object({
  id: z.string(),
  gatewayId: z.string(),
  name: z.string(),
  pairedAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  /**
   * Set when it keeps a copy of its website jobs here (M1-4); syncedAt is null until the first sync is done. away: it
   * has not synced for a day, so an agent may work on our server meanwhile.
   */
  copy: z.object({ syncedAt: z.iso.datetime().nullable(), away: z.boolean() }).nullable(),
});

export type SavedGatewayDto = z.infer<typeof savedGatewaySchema>;

/** GET /api/v1/changes: what was done on the copy that its gateway has not settled, or has refused. */
export const copyChangesSchema = z.object({
  waiting: z.number().int(),
  /** When the newest of the waiting ones was made. */
  newestAt: z.iso.datetime().nullable(),
  refused: z.array(z.object({ id: z.string(), at: z.iso.datetime(), by: z.enum(['owner', 'agent']), kind: z.string(), url: z.string().nullable(), message: z.string() })),
});

export type CopyChanges = z.infer<typeof copyChangesSchema>;
export type RefusedChange = CopyChanges['refused'][number];

/** What POST /api/gateways answers, as the browser reads it: the signed note to hand to the gateway, or null. */
export const recordedGatewaySchema = z.object({ data: z.object({ accountLink: z.string().nullable() }) });
