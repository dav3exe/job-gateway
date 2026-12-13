'use server';

import { revalidatePath } from 'next/cache';
import { gateway, GatewayError } from '@/lib/gateway';
import { instructionsForSchema } from '@/lib/instructions-for';
import { requireSession } from '@/lib/session';
import { instructionTargetSchema } from '@/schemas/gateway.schema';
import { instructionsSaveSchema, sendPolicyPatch, type InstructionsSaveInput } from '@/schemas/instructions.schema';
import type { ActionResult } from '@/lib/action-result';
import { saveChatInstructions, saveSiteInstructions } from '../sources/actions';

/** Saves your general instructions, or one platform's, with the send setting; empty text removes them. */
export async function savePlatformInstructions(platform: string, input: InstructionsSaveInput): Promise<ActionResult> {
  await requireSession();
  const parsedPlatform = instructionTargetSchema.safeParse(platform);
  const parsed = instructionsSaveSchema.safeParse(input);
  if (!parsedPlatform.success) return { ok: false, message: 'Unknown platform.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  try {
    // General has no level above, so "follow" there means the default: draft. Left out, the setting is kept.
    const { sendPolicy } = sendPolicyPatch(parsed.data);
    const saved = await gateway.setPlatformInstructions(parsedPlatform.data, parsed.data.instructions || null, sendPolicy);
    revalidatePath('/gateway');
    revalidatePath('/sources');
    return { ok: true, message: saved.instructions || saved.sendPolicy ? 'Saved. The agent follows them from its next run.' : 'Instructions removed.' };
  } catch (error) {
    return { ok: false, message: error instanceof GatewayError ? error.message : 'Could not save the instructions.' };
  }
}

/** Saves one alert inbox's instructions and send setting; empty text removes them. */
async function saveInboxInstructions(id: string, input: InstructionsSaveInput): Promise<ActionResult> {
  const parsed = instructionsSaveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  try {
    const inbox = await gateway.updateEmailInbox(id, { instructions: parsed.data.instructions || null, ...sendPolicyPatch(parsed.data) });
    revalidatePath('/sources');
    return { ok: true, message: inbox.instructions || inbox.sendPolicy ? 'Saved. The agent follows them for jobs from this inbox.' : 'Instructions removed.' };
  } catch (error) {
    return { ok: false, message: error instanceof GatewayError ? error.message : 'Could not save the instructions.' };
  }
}

/**
 * Saves the instructions chosen in the Gateway page's "For" dropdown: general, an app, or one watched chat,
 * job website or alert inbox (the same values as /gateway?for=).
 */
export async function saveInstructionsFor(target: string, input: InstructionsSaveInput): Promise<ActionResult> {
  await requireSession();
  const parsedTarget = instructionsForSchema.safeParse(target);
  if (!parsedTarget.success) return { ok: false, message: 'Choose what the instructions are for.' };
  const [kind, id = ''] = parsedTarget.data.split(':');
  let result: ActionResult;
  if (kind === 'chat') result = await saveChatInstructions(id, input);
  else if (kind === 'site') result = await saveSiteInstructions(id, input);
  else if (kind === 'inbox') result = await saveInboxInstructions(id, input);
  else return savePlatformInstructions(parsedTarget.data, input);
  revalidatePath('/gateway');
  return result;
}
