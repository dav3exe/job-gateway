import { z } from 'zod';

/**
 * The instructions form. Same field names and limit as the gateway; an empty box clears the text.
 * sendPolicy "inherit" is sent as null, so the level above applies (general has no level above).
 */
export const instructionsFormSchema = z.object({
  instructions: z.string().trim().max(10_000, { error: 'Keep instructions under 10,000 characters.' }),
  sendPolicy: z.enum(['inherit', 'draft', 'send'], { error: 'Choose how the agent may send.' }),
});

export type InstructionsFormInput = z.infer<typeof instructionsFormSchema>;

export const toSendPolicy = (value: InstructionsFormInput['sendPolicy']) => (value === 'inherit' ? null : value);
