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

/**
 * What a save sends: sendPolicy only when the owner changed it in this form. Left out, the gateway keeps
 * the stored setting, so an older tab saving its text cannot undo a newer Sending choice.
 */
export const instructionsSaveSchema = instructionsFormSchema.extend({ sendPolicy: instructionsFormSchema.shape.sendPolicy.optional() });
export type InstructionsSaveInput = z.infer<typeof instructionsSaveSchema>;

/** The sendPolicy part of a gateway update: absent when the form did not change it, null for "follow". */
export const sendPolicyPatch = (input: InstructionsSaveInput) => (input.sendPolicy === undefined ? {} : { sendPolicy: toSendPolicy(input.sendPolicy) });
