import 'server-only';
import { z } from 'zod';

/**
 * How the hosted site tells owners about their work (docs/plans/mobile.md, M1-5): email through Brevo first, and
 * Web Push in browsers that allowed it. Each is off until its keys are in the env file, so a site without them
 * still runs; nothing here is needed in password mode.
 */

const emailSchema = z.object({
  apiKey: z.string().min(20),
  fromEmail: z.email(),
  fromName: z.string().trim().min(1).max(70),
});

export type EmailConfig = z.infer<typeof emailSchema>;

/** Brevo's key and the sender it verified; null while either is missing. */
export function emailConfig(): EmailConfig | null {
  const parsed = emailSchema.safeParse({
    apiKey: process.env.BREVO_API_KEY?.trim(),
    fromEmail: process.env.NOTIFY_FROM_EMAIL?.trim(),
    fromName: process.env.NOTIFY_FROM_NAME?.trim() || 'Job Gateway',
  });
  return parsed.success ? parsed.data : null;
}

/** P-256 keys, base64url: 65 bytes public (87 characters), 32 bytes private (43 characters). */
const pushSchema = z.object({
  publicKey: z.string().regex(/^[\w-]{87}$/),
  privateKey: z.string().regex(/^[\w-]{43}$/),
  subject: z.string().regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/),
});

export type PushConfig = z.infer<typeof pushSchema>;

/** The VAPID keys that sign our pushes (made by `npm run make-push-keys`); null while any is missing. */
export function pushConfig(): PushConfig | null {
  const parsed = pushSchema.safeParse({
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim(),
    privateKey: process.env.VAPID_PRIVATE_KEY?.trim(),
    subject: process.env.VAPID_SUBJECT?.trim(),
  });
  return parsed.success ? parsed.data : null;
}

/** Where links in emails and notifications point: the live site, or PUBLIC_SITE_URL (a preview, or local testing). */
export function siteUrl(): string {
  const override = process.env.PUBLIC_SITE_URL?.trim().replace(/\/+$/, '');
  return override || `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? 'job-gateway-one.vercel.app'}`;
}
