'use server';

import { revalidatePath } from 'next/cache';
import { gateway, GatewayError } from '@/lib/gateway';
import { requireSession } from '@/lib/session';
import { instructionPlatformSchema } from '@/schemas/gateway.schema';
import { instructionsFormSchema, type InstructionsFormInput } from '@/schemas/instructions.schema';
import type { ActionResult } from '../actions';

/** Saves your standing instructions for the agent about one platform; empty removes them. */
export async function savePlatformInstructions(platform: string, input: InstructionsFormInput): Promise<ActionResult> {
  await requireSession();
  const parsedPlatform = instructionPlatformSchema.safeParse(platform);
  const parsed = instructionsFormSchema.safeParse(input);
  if (!parsedPlatform.success) return { ok: false, message: 'Unknown platform.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  try {
    const saved = await gateway.setPlatformInstructions(parsedPlatform.data, parsed.data.instructions || null);
    revalidatePath('/gateway');
    return { ok: true, message: saved.instructions ? 'Saved. The agent follows them from its next run.' : 'Instructions removed.' };
  } catch (error) {
    return { ok: false, message: error instanceof GatewayError ? error.message : 'Could not save the instructions.' };
  }
}
