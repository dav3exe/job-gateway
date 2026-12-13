import { z } from 'zod';

/** Field names match the User and SavedGateway models (prisma/schema.prisma). */

const email = z
  .string()
  .trim()
  .min(1, { error: 'Enter your email address.' })
  .max(254, { error: 'That email address is too long.' })
  .pipe(z.email({ error: 'Enter an email address like name@example.com.' }))
  .transform((value) => value.toLowerCase());

export const signInSchema = z.object({
  email,
  password: z.string().min(1, { error: 'Enter your password.' }).max(200, { error: 'That is longer than any password this dashboard accepts.' }),
});

export const signUpSchema = z.object({
  email,
  password: z
    .string()
    .min(10, { error: 'Use at least 10 characters.' })
    .max(200, { error: 'Use at most 200 characters.' }),
});

export type SignInInput = z.input<typeof signInSchema>;
export type SignInValues = z.output<typeof signInSchema>;
export type SignUpInput = z.input<typeof signUpSchema>;
export type SignUpValues = z.output<typeof signUpSchema>;

export type AccountFormResult = { ok: false; message: string } | undefined;

/** POST /api/gateways: what a browser reports after pairing with (or reaching) a gateway. */
export const recordGatewaySchema = z.strictObject({
  gatewayId: z.string().regex(/^gw_[0-9a-f-]{36}$/, { error: 'Not a gateway id.' }),
  name: z.string().trim().min(1).max(100),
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
});

export type SavedGatewayDto = z.infer<typeof savedGatewaySchema>;
