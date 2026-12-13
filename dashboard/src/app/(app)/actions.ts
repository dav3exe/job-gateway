'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { gateway, GatewayError } from '@/lib/gateway';
import { deleteSession, requireSession } from '@/lib/session';
import { NEEDS_YOU_COOKIE, needsYouKeySchema, parseDismissed, serializeDismissed } from '@/lib/needs-you';
import { SETUP_HIDDEN_COOKIE } from '@/lib/setup-hidden';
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

/** Hides or shows the "Set up your gateway" checklist (and the Gateway tab's count) in this browser. */
export async function setSetupHidden(hidden: boolean): Promise<void> {
  await requireSession();
  const store = await cookies();
  if (z.boolean().parse(hidden)) {
    store.set(SETUP_HIDDEN_COOKIE, '1', { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 365 * 24 * 60 * 60 });
  } else {
    store.delete(SETUP_HIDDEN_COOKIE);
  }
  revalidatePath('/', 'layout');
}

/** Hides one "Needs you" item in this browser; a new item shows the bar again. */
export async function dismissNeedsYou(key: string): Promise<void> {
  await requireSession();
  const parsed = needsYouKeySchema.safeParse(key);
  if (!parsed.success) return;
  const store = await cookies();
  const keys = parseDismissed(store.get(NEEDS_YOU_COOKIE)?.value).filter((existing) => existing !== parsed.data);
  store.set(NEEDS_YOU_COOKIE, serializeDismissed([...keys, parsed.data]), { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 365 * 24 * 60 * 60 });
  revalidatePath('/', 'layout');
}

export async function signOut(): Promise<void> {
  await deleteSession();
  redirect('/login');
}
