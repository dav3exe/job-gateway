'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { gateway, GatewayError } from '@/lib/gateway';
import { deleteSession, requireSession } from '@/lib/session';
import { NEEDS_YOU_COOKIE, needsYouKeySchema, parseDismissed, serializeDismissed } from '@/lib/needs-you';
import { SETUP_HIDDEN_COOKIE } from '@/lib/setup-hidden';
import { statusLabel } from '@/components/status-badge';
import { draftBackSchema, draftEditSchema, type DraftBackInput, type DraftEditInput } from '@/schemas/draft.schema';
import { jobStatusSchema, settableStatusSchema } from '@/schemas/gateway.schema';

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

/**
 * An Undo refused because the decision changed since the page loaded (the refresh may move the row),
 * or one with nothing to do because the job was already back to New.
 */
export type UndoResult = ActionResult | { ok: false; message: string; changed: true } | { ok: true; message: string; alreadyNew: true };

const undoSchema = z.object({ jobId: z.string().min(1).max(64), shown: jobStatusSchema, shownAt: z.string().max(40).nullable() });

/**
 * Agent page Undo: puts a decided job back to New, but only if it still has the very decision the row
 * showed: the same status made at the same time (`shownAt`, its statusChangedAt), so a decision that
 * changed and changed back is not wiped out either. If it changed, nothing changes and the list
 * reloads. A job already back to New (an Undo whose answer was lost, or Back to new elsewhere) writes
 * nothing and says it was already New, not that this Undo did it. The gateway has no conditional update, so a decision landing in the moment
 * between the check and the write can still be overwritten.
 */
export async function undoDecision(jobId: string, shown: string, shownAt: string | null): Promise<UndoResult> {
  await requireSession();
  const parsed = undoSchema.safeParse({ jobId, shown, shownAt });
  if (!parsed.success) return { ok: false, message: 'That decision cannot be undone.' };
  try {
    const job = await gateway.job(parsed.data.jobId);
    if (job.status === 'new') {
      revalidatePath('/');
      revalidatePath('/agent');
      return { ok: true, alreadyNew: true, message: 'It was already back to New.' };
    }
    if (job.status !== parsed.data.shown || job.statusChangedAt !== parsed.data.shownAt) {
      revalidatePath('/agent');
      return { ok: false, changed: true, message: `Not undone: the decision changed to ${statusLabel(job.status)} since this page loaded, so it was left as it is.` };
    }
    await gateway.updateJob(parsed.data.jobId, { status: 'new' });
  } catch (error) {
    return { ok: false, message: error instanceof GatewayError ? error.message : 'Could not undo the decision.' };
  }
  revalidatePath('/');
  revalidatePath('/agent');
  return { ok: true, message: 'Put back to New.' };
}

const draftRefSchema = z.object({ jobId: z.string().min(1).max(64), version: z.number().int().min(1) });

/** A draft that changed while you were reading it: say so, and show the new one. */
function draftFailure(error: unknown, fallback: string): ActionResult {
  revalidatePath('/');
  if (error instanceof GatewayError && error.code === 'CONFLICT') {
    return { ok: false, message: 'The agent changed this draft while you were reading it. The new version is shown now; read it before approving.' };
  }
  return { ok: false, message: error instanceof GatewayError ? error.message : fallback };
}

/** Approves the version of the draft you read; with edits, your text is what the agent sends. */
export async function approveDraft(jobId: string, version: number, edits?: DraftEditInput): Promise<ActionResult> {
  await requireSession();
  const ref = draftRefSchema.safeParse({ jobId, version });
  if (!ref.success) return { ok: false, message: 'Unknown draft.' };
  const parsedEdits = edits ? draftEditSchema.safeParse(edits) : null;
  if (parsedEdits && !parsedEdits.success) return { ok: false, message: parsedEdits.error.issues[0]?.message ?? 'Check the message.' };
  try {
    await gateway.approveDraft(ref.data.jobId, {
      version: ref.data.version,
      ...(parsedEdits?.success ? { text: parsedEdits.data.text, subject: parsedEdits.data.subject || null } : {}),
    });
  } catch (error) {
    return draftFailure(error, 'Could not approve the draft.');
  }
  revalidatePath('/');
  revalidatePath('/agent');
  return { ok: true, message: 'Approved. Your agent sends it and marks it sent.' };
}

/** Sends a draft back to the agent with what to change. */
export async function sendDraftBack(jobId: string, version: number, input: DraftBackInput): Promise<ActionResult> {
  await requireSession();
  const ref = draftRefSchema.safeParse({ jobId, version });
  const parsed = draftBackSchema.safeParse(input);
  if (!ref.success) return { ok: false, message: 'Unknown draft.' };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Say what to change.' };
  try {
    await gateway.requestDraftChanges(ref.data.jobId, { version: ref.data.version, note: parsed.data.note });
  } catch (error) {
    return draftFailure(error, 'Could not send the draft back.');
  }
  revalidatePath('/');
  revalidatePath('/agent');
  return { ok: true, message: 'Sent back. Your agent rewrites it and it comes back here.' };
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
/**
 * Forgets dismissals that no longer apply (an alert inbox that works again), so its next failure shows the
 * Needs you bar again. Nothing on screen changes, so nothing is revalidated.
 */
export async function forgetNeedsYou(keys: string[]): Promise<void> {
  await requireSession();
  const forget = new Set(z.array(needsYouKeySchema).max(50).catch([]).parse(keys));
  if (forget.size === 0) return;
  const store = await cookies();
  const kept = parseDismissed(store.get(NEEDS_YOU_COOKIE)?.value).filter((existing) => !forget.has(existing));
  store.set(NEEDS_YOU_COOKIE, serializeDismissed(kept), { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 365 * 24 * 60 * 60 });
}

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
