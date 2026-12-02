import 'server-only';
import { z } from 'zod';

/** Each part is checked only where it is used, so a missing password does not break gateway reads. */

const gatewaySchema = z.object({
  GATEWAY_URL: z.url().default('http://127.0.0.1:4100'),
  GATEWAY_API_KEY: z.string({ error: 'GATEWAY_API_KEY is not set. Run: npm run setup-env' }).min(32, { error: 'GATEWAY_API_KEY must be the gateway API_KEY. Run: npm run setup-env' }),
});

const sessionSchema = z
  .string({ error: 'SESSION_SECRET is not set. Run: npm run setup-env' })
  .min(32, { error: 'SESSION_SECRET must be at least 32 characters. Run: npm run setup-env' });

/** bcrypt hash, base64-encoded: Next.js expands `$` in env files and bcrypt hashes are full of them. */
const passwordHashSchema = z
  .string({ error: 'No dashboard password yet. Run: npm run set-password' })
  .min(1, { error: 'No dashboard password yet. Run: npm run set-password' })
  .transform((value) => Buffer.from(value, 'base64').toString('utf8'))
  .refine((hash) => /^\$2[aby]\$\d{2}\$.{53}$/.test(hash), { error: 'DASHBOARD_PASSWORD_HASH_B64 is not valid. Run: npm run set-password' });

export function gatewayEnv(): z.infer<typeof gatewaySchema> {
  return gatewaySchema.parse(process.env);
}

export function sessionSecret(): string {
  return sessionSchema.parse(process.env.SESSION_SECRET);
}

export function passwordHash(): string {
  return passwordHashSchema.parse(process.env.DASHBOARD_PASSWORD_HASH_B64);
}
