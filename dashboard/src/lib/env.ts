import 'server-only';
import { z } from 'zod';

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
 * on the same computer as the gateway. `accounts`: email and password accounts kept in Neon Postgres, for the hosted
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
