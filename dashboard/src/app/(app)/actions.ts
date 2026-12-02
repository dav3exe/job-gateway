'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { gateway, GatewayError } from '@/lib/gateway';
import { deleteSession, requireSession } from '@/lib/session';
import { settableStatusSchema } from '@/schemas/gateway.schema';

const setStatusSchema = z.object({ jobId: z.string().min(1).max(64), status: settableStatusSchema });

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

/** Records your decision on a job in the gateway, the same field the agent writes. */
export async function setJobStatus(jobId: string, status: string): Promise<ActionResult> {
  await requireSession();
  const parsed = setStatusSchema.safeParse({ jobId, status });
  if (!parsed.success) return { ok: false, message: 'That status cannot be set.' };
  try {
    await gateway.updateJob(parsed.data.jobId, { status: parsed.data.status });
  } catch (error) {
    return { ok: false, message: error instanceof GatewayError ? error.message : 'Could not save the change.' };
  }
  revalidatePath('/');
  revalidatePath('/agent');
  return { ok: true, message: `Marked ${parsed.data.status}.` };
}

export async function signOut(): Promise<void> {
  await deleteSession();
  redirect('/login');
}
