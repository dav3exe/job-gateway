import { z } from 'zod';

/** The instructions form. Same field name and limit as the gateway; an empty box clears them. */
export const instructionsFormSchema = z.object({
  instructions: z.string().trim().max(10_000, { error: 'Keep instructions under 10,000 characters.' }),
});

export type InstructionsFormInput = z.infer<typeof instructionsFormSchema>;
