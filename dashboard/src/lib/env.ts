import 'server-only';
import type { KeyObject } from 'node:crypto';
import { z } from 'zod';
import { readLinkKey } from './account-link-token';

/**
 * Each part is checked only where it is used. The dashboard holds no gateway key: the browser reads the
 * gateway with its own paired secret (H4).
 */

const sessionSchema = z
  .string({ error: 'SESSION_SECRET is not set. Run: npm run setup-env' })
  .min(32, { error: 'SESSION_SECRET must be at least 32 characters. Run: npm run setup-env' });

/** bcrypt hash, base64-encoded: Next.js expands `$` in env files and bcrypt hashes are full of them. */
const passwordHashSchema = z
  .string({ error: 'No dashboard password yet. Run: npm run set-password' })
  .min(1, { error: 'No dashboard password yet. Run: npm run set-password' })
  .transform((value) => Buffer.from(value, 'base64').toString('utf8'))
  .refine((hash) => /^\$2[aby]\$\d{2}\$.{53}$/.test(hash), { error: 'DASHBOARD_PASSWORD_HASH_B64 is not valid. Run: npm run set-password' });

export function sessionSecret(): string {
  return sessionSchema.parse(process.env.SESSION_SECRET);
}

export function passwordHash(): string {
  return passwordHashSchema.parse(process.env.DASHBOARD_PASSWORD_HASH_B64);
}

/**
 * How people sign in. `password` (the default): one owner, the password from set-password, for a dashboard run
 * on the same computer as the gateway. `accounts`: Google sign-in, accounts kept in Neon Postgres, for the hosted
 * dashboard (docs/plans/hosted-dashboard.md, H6).
 */
const authModeSchema = z.enum(['password', 'accounts'], { error: 'AUTH_MODE is password or accounts.' }).default('password');

export type AuthMode = z.infer<typeof authModeSchema>;

export function authMode(): AuthMode {
  return authModeSchema.parse(process.env.AUTH_MODE || undefined);
}

const databaseUrlSchema = z
  .string({ error: 'DATABASE_URL is not set. Accounts (AUTH_MODE=accounts) keep their users in Neon Postgres.' })
  .regex(/^postgres(ql)?:\/\//, { error: 'DATABASE_URL starts with postgresql:// (copy it from the Neon console).' });

/** Neon's pooled connection string, for the app. Migrations use DATABASE_URL_UNPOOLED (prisma.config.ts). */
export function databaseUrl(): string {
  return databaseUrlSchema.parse(process.env.DATABASE_URL);
}

/**
 * Who may open the admin page of the hosted dashboard (AUTH_MODE=accounts): ADMIN_EMAILS, separated by commas.
 * Empty or not set means nobody. Read on every check, so removing an email takes effect at once.
 */
export function adminEmails(): ReadonlySet<string> {
  return new Set((process.env.ADMIN_EMAILS ?? '').split(',').map(normalEmail).filter(Boolean));
}

/** One spelling for comparing emails: no spaces around it, lower case. */
export const normalEmail = (email: string): string => email.trim().toLowerCase();

/** Signs the notes that let a linked gateway's agent work (lib/account-link-token.ts); null until it is set. */
export function accountLinkKey(): KeyObject | null {
  const value = process.env.ACCOUNT_LINK_PRIVATE_KEY?.trim();
  return value ? readLinkKey(value) : null;
}

const googleSchema = z.object({
  clientId: z
    .string({ error: 'GOOGLE_CLIENT_ID is not set. Accounts sign in with Google (Google Cloud console, OAuth client).' })
    .regex(/^[\w.-]+\.apps\.googleusercontent\.com$/, { error: 'GOOGLE_CLIENT_ID ends with .apps.googleusercontent.com.' }),
  clientSecret: z.string({ error: 'GOOGLE_CLIENT_SECRET is not set.' }).min(10, { error: 'GOOGLE_CLIENT_SECRET looks too short.' }),
});

/** The Google OAuth client the hosted dashboard signs people in with (AUTH_MODE=accounts). */
export function googleClient(): z.infer<typeof googleSchema> {
  return googleSchema.parse({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET });
}
