import { z } from 'zod';

/** The owner's notification settings, as GET /api/notifications returns them. */
export const notificationSettingsSchema = z.object({
  email: z.object({
    /** Brevo is set up on the site: without it the email switches do nothing. */
    available: z.boolean(),
    address: z.string(),
    drafts: z.boolean(),
    daily: z.boolean(),
    news: z.boolean(),
  }),
  push: z.object({
    /** The site's VAPID public key, or null while push is not set up. */
    publicKey: z.string().nullable(),
    /** Browsers of this account that allowed notifications. */
    browsers: z.number().int().nonnegative(),
  }),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

/** PATCH /api/notifications: any of the email switches. */
export const notificationSettingsBodySchema = z
  .object({ drafts: z.boolean().optional(), daily: z.boolean().optional(), news: z.boolean().optional() })
  .strict()
  .refine((body) => body.drafts !== undefined || body.daily !== undefined || body.news !== undefined, { error: 'Send drafts, daily or news.' });
export type NotificationSettingsBody = z.infer<typeof notificationSettingsBodySchema>;

/** What a browser's PushManager gives (PushSubscription.toJSON()); only https push services are taken. */
export const pushSubscriptionBodySchema = z.object({
  endpoint: z.url({ protocol: /^https$/, error: 'That is not a push service address.' }).max(2000),
  keys: z.object({
    p256dh: z.string().regex(/^[\w-]{80,100}$/, { error: 'That browser key is not valid.' }),
    auth: z.string().regex(/^[\w-]{16,30}$/, { error: 'That browser key is not valid.' }),
  }),
});

export const pushEndpointBodySchema = z.object({ endpoint: z.string().min(1).max(2000) });
