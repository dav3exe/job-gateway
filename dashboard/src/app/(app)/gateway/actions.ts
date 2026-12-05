'use server';

import { revalidatePath } from 'next/cache';
import { gateway, GatewayError } from '@/lib/gateway';
import { requireSession } from '@/lib/session';
import { instructionTargetSchema } from '@/schemas/gateway.schema';
import { instructionsFormSchema, toSendPolicy, type InstructionsFormInput } from '@/schemas/instructions.schema';
import type { ActionResult } from '../actions';

/** Saves your general instructions, or one platform's, with the send setting; empty text removes them. */
export async function savePlatformInstructions(platform: string, input: InstructionsFormInput): Promise<ActionResult> {
  await requireSession();
  const parsedPlatform = instructionTargetSchema.safeParse(platform);
  const parsed = instructionsFormSchema.safeParse(input);
  if (!parsedPlatform.success) return { ok: false, message: 'Unknown platform.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  try {
    // General has no level above, so "follow" there means the default: draft.
    const sendPolicy = toSendPolicy(parsed.data.sendPolicy);
    const saved = await gateway.setPlatformInstructions(parsedPlatform.data, parsed.data.instructions || null, sendPolicy);
    revalidatePath('/gateway');
    revalidatePath('/sources');
    return { ok: true, message: saved.instructions || saved.sendPolicy ? 'Saved. The agent follows them from its next run.' : 'Instructions removed.' };
  } catch (error) {
    return { ok: false, message: error instanceof GatewayError ? error.message : 'Could not save the instructions.' };
  }
}
