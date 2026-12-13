'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { gateway, GatewayError } from '@/lib/gateway';
import { requireSession } from '@/lib/session';
import { instructionsSaveSchema, sendPolicyPatch, type InstructionsSaveInput } from '@/schemas/instructions.schema';
import type { ActionResult } from '@/lib/action-result';

/*
 * A chat's and a job site's instructions, saved from the Gateway page's instructions box. Every other
 * Sources change runs in the browser (use-source-actions.ts); these move with the Gateway page.
 */

const idSchema = z.string().min(1).max(64);

function failure(error: unknown, fallback: string): string {
  return error instanceof GatewayError ? error.message : fallback;
}

/** Saves your instructions for the agent about one chat; empty removes them. */
export async function saveChatInstructions(id: string, input: InstructionsSaveInput): Promise<ActionResult> {
  await requireSession();
  const parsedId = idSchema.safeParse(id);
  const parsed = instructionsSaveSchema.safeParse(input);
  if (!parsedId.success) return { ok: false, message: 'Unknown chat.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  try {
    const chat = await gateway.updateChat(parsedId.data, { instructions: parsed.data.instructions || null, ...sendPolicyPatch(parsed.data) });
    revalidatePath('/sources');
    return { ok: true, message: chat.instructions || chat.sendPolicy ? 'Saved. The agent follows them from its next run.' : 'Instructions removed.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the instructions.') };
  }
}

/** Saves your instructions for the agent about one job site; empty removes them. */
export async function saveSiteInstructions(id: string, input: InstructionsSaveInput): Promise<ActionResult> {
  await requireSession();
  const parsedId = idSchema.safeParse(id);
  const parsed = instructionsSaveSchema.safeParse(input);
  if (!parsedId.success) return { ok: false, message: 'Unknown site.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  try {
    const site = await gateway.updateJobSite(parsedId.data, { instructions: parsed.data.instructions || null, ...sendPolicyPatch(parsed.data) });
    revalidatePath('/sources');
    return { ok: true, message: site.instructions || site.sendPolicy ? 'Saved. The agent follows them from its next search.' : 'Instructions removed.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the instructions.') };
  }
}
