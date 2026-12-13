'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { z } from 'zod';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { instructionsForSchema } from '@/lib/instructions-for';
import { gatewayKeys } from '@/lib/query-keys';
import { instructionTargetSchema } from '@/schemas/gateway.schema';
import { instructionsSaveSchema, sendPolicyPatch, type InstructionsSaveInput } from '@/schemas/instructions.schema';

const idSchema = z.string().min(1).max(64);

const failure = (error: unknown): ActionResult => ({ ok: false, message: error instanceof GatewayError ? error.message : 'Could not save the instructions.' });

/** Your general instructions, or one platform's, with the send setting; empty text removes them. */
async function savePlatformInstructions(platform: string, input: InstructionsSaveInput): Promise<ActionResult> {
  const parsedPlatform = instructionTargetSchema.safeParse(platform);
  const parsed = instructionsSaveSchema.safeParse(input);
  if (!parsedPlatform.success) return { ok: false, message: 'Unknown platform.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  try {
    // General has no level above, so "follow" there means the default: draft. Left out, the setting is kept.
    const { sendPolicy } = sendPolicyPatch(parsed.data);
    const saved = await browserGateway.setPlatformInstructions(parsedPlatform.data, parsed.data.instructions || null, sendPolicy);
    return { ok: true, message: saved.instructions || saved.sendPolicy ? 'Saved. The agent follows them from its next run.' : 'Instructions removed.' };
  } catch (error) {
    return failure(error);
  }
}

/** One watched chat's, job site's or alert inbox's instructions and send setting; empty text removes them. */
async function saveSourceInstructions(kind: 'chat' | 'site' | 'inbox', id: string, input: InstructionsSaveInput): Promise<ActionResult> {
  const parsedId = idSchema.safeParse(id);
  const parsed = instructionsSaveSchema.safeParse(input);
  if (!parsedId.success) return { ok: false, message: kind === 'chat' ? 'Unknown chat.' : kind === 'site' ? 'Unknown site.' : 'Unknown inbox.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the instructions.' };
  const patch = { instructions: parsed.data.instructions || null, ...sendPolicyPatch(parsed.data) };
  try {
    if (kind === 'chat') {
      const chat = await browserGateway.updateChat(parsedId.data, patch);
      return { ok: true, message: chat.instructions || chat.sendPolicy ? 'Saved. The agent follows them from its next run.' : 'Instructions removed.' };
    }
    if (kind === 'site') {
      const site = await browserGateway.updateJobSite(parsedId.data, patch);
      return { ok: true, message: site.instructions || site.sendPolicy ? 'Saved. The agent follows them from its next search.' : 'Instructions removed.' };
    }
    const inbox = await browserGateway.updateEmailInbox(parsedId.data, patch);
    return { ok: true, message: inbox.instructions || inbox.sendPolicy ? 'Saved. The agent follows them for jobs from this inbox.' : 'Instructions removed.' };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Saves the instructions chosen in the Gateway page's "For" dropdown: general, an app, or one watched chat,
 * job website or alert inbox (the same values as /gateway?for=).
 */
async function saveInstructionsFor(target: string, input: InstructionsSaveInput): Promise<ActionResult> {
  const parsedTarget = instructionsForSchema.safeParse(target);
  if (!parsedTarget.success) return { ok: false, message: 'Choose what the instructions are for.' };
  const [kind, id = ''] = parsedTarget.data.split(':');
  if (kind === 'chat' || kind === 'site' || kind === 'inbox') return saveSourceInstructions(kind, id, input);
  return savePlatformInstructions(parsedTarget.data, input);
}

/**
 * Instruction saves, sent from the browser with this browser's paired secret (H4). After each one every
 * gateway query is refetched (the instructions show on Gateway, Sources and Agent), and the parts still
 * rendered on the server are refreshed.
 */
export function useInstructionActions() {
  const client = useQueryClient();
  const router = useRouter();
  return useMemo(
    () => ({
      async saveInstructionsFor(target: string, input: InstructionsSaveInput): Promise<ActionResult> {
        try {
          return await saveInstructionsFor(target, input);
        } finally {
          await client.invalidateQueries({ queryKey: gatewayKeys.all });
          router.refresh();
        }
      },
    }),
    [client, router],
  );
}
