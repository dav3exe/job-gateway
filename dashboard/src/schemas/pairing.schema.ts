import { z } from 'zod';

/** The code typed into the Connect screen; mirrors confirmPairingBodySchema in the gateway (6 digits). Spaces are allowed, as the window shows "123 456". */
export const pairingCodeSchema = z.object({
  code: z
    .string()
    .transform((value) => value.replace(/\s+/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, { error: 'The code is 6 digits, as shown in the Job Gateway window.' })),
});

export type PairingCodeInput = z.input<typeof pairingCodeSchema>;
export type PairingCodeValues = z.output<typeof pairingCodeSchema>;
