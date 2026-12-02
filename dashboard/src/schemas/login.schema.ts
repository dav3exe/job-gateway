import { z } from 'zod';

export const loginSchema = z.object({
  password: z
    .string()
    .min(1, { error: 'Enter your dashboard password.' })
    .max(200, { error: 'That is longer than any password this dashboard accepts.' }),
});

export type LoginInput = z.infer<typeof loginSchema>;

export type LoginResult = { ok: false; message: string } | undefined;
