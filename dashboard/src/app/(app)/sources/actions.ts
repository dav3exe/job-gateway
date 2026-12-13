'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { gateway, GatewayError } from '@/lib/gateway';
import { requireSession } from '@/lib/session';
import { jobSiteFormSchema, toWebUrl, type JobSiteFormInput, type JobSiteFormResult } from '@/schemas/job-site.schema';
import { instructionsSaveSchema, sendPolicyPatch, type InstructionsSaveInput } from '@/schemas/instructions.schema';
import {
  addEmailInboxFormSchema,
  editEmailInboxFormSchema,
  showsServerFields,
  toSenderList,
  type AddEmailInboxFormInput,
  type EditEmailInboxFormInput,
  type EmailInboxFormResult,
} from '@/schemas/email-inbox.schema';
import { chatAppSchema, SWEEP_HOURS, type ChatApp } from '@/schemas/gateway.schema';
import type { ActionResult } from '@/lib/action-result';

const idSchema = z.string().min(1).max(64);

function failure(error: unknown, fallback: string): string {
  return error instanceof GatewayError ? error.message : fallback;
}

/** Adds a pasted site for the agent to search. */
export async function addJobSite(input: JobSiteFormInput): Promise<JobSiteFormResult> {
  await requireSession();
  const parsed = jobSiteFormSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0] === 'searchFor' ? 'searchFor' : 'url';
    return { ok: false, field, message: issue?.message ?? 'Check the address.' };
  }
  const url = toWebUrl(parsed.data.url);
  if (!url) return { ok: false, field: 'url', message: 'Enter a web address, like indeed.com.' };
  try {
    const site = await gateway.addJobSite({ url, ...(parsed.data.searchFor ? { searchFor: parsed.data.searchFor } : {}) });
    revalidatePath('/sources');
    return { ok: true, message: `Added ${site.name}. Your agent searches it the next time it looks for jobs.` };
  } catch (error) {
    if (error instanceof GatewayError && error.code === 'CONFLICT') return { ok: false, field: 'url', message: 'That site is already on the list.' };
    if (error instanceof GatewayError && error.code === 'VALIDATION_ERROR') return { ok: false, field: 'url', message: 'The gateway could not use that address.' };
    return { ok: false, message: failure(error, 'Could not add the site.') };
  }
}

/** Turns a site on or off for the agent; its jobs stay either way. */
export async function setJobSiteEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  await requireSession();
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    const site = await gateway.updateJobSite(parsed.data, { enabled });
    revalidatePath('/sources');
    return { ok: true, message: enabled ? `Watching ${site.name}.` : `Stopped watching ${site.name}. It stays on the list; the agent skips it.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the change.') };
  }
}

/** How often the agent sweeps a site, in hours. */
export async function setSiteSweepHours(id: string, hours: number): Promise<ActionResult> {
  await requireSession();
  const parsed = idSchema.safeParse(id);
  if (!parsed.success || !(SWEEP_HOURS as readonly number[]).includes(hours)) return { ok: false, message: 'Pick one of the listed intervals.' };
  try {
    const site = await gateway.updateJobSite(parsed.data, { sweepEveryHours: hours });
    revalidatePath('/sources');
    return { ok: true, message: `${site.name} is swept every ${String(hours)} ${hours === 1 ? 'hour' : 'hours'}.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the interval.') };
  }
}

/** Wakes the agent to sweep a site now (also switches it back on if it was off). */
export async function sweepSiteNow(id: string): Promise<ActionResult> {
  await requireSession();
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    const site = await gateway.sweepJobSite(parsed.data);
    revalidatePath('/sources');
    return { ok: true, message: `Asked your agent to sweep ${site.name} now.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not ask for a sweep.') };
  }
}

/**
 * Starts or stops watching a WhatsApp chat. A newly watched group is a job source; stopping keeps
 * what was already stored. Watching starts from now: earlier posts in that chat are not fetched.
 */
export async function setChatWatched(id: string, watched: boolean): Promise<ActionResult> {
  await requireSession();
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown chat.' };
  try {
    const chat = await gateway.updateChat(parsed.data, watched ? { monitored: true, role: 'job_source' } : { monitored: false });
    revalidatePath('/sources');
    revalidatePath('/');
    const name = chat.name ?? 'That chat';
    return { ok: true, message: watched ? `Watching ${name}. New posts there are captured from now on.` : `Stopped watching ${name}.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the change.') };
  }
}

/**
 * Turns reading WhatsApp or Telegram on or off. Off pauses it (the device stays linked, the login stays
 * saved); on connects again and fetches what arrived meanwhile. Every page shows the new state.
 */
export async function setChatAppOn(app: ChatApp, on: boolean): Promise<ActionResult> {
  await requireSession();
  const parsed = chatAppSchema.safeParse(app);
  if (!parsed.success) return { ok: false, message: 'Unknown app.' };
  const name = parsed.data === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  try {
    await gateway.setChatAppPaused(parsed.data, !on);
    // The top bar, Home and Gateway show the state too.
    revalidatePath('/', 'layout');
    return {
      ok: true,
      message: on ? `${name} is on. Catching up on messages that arrived while it was paused.` : `${name} is paused. Nothing new is read until you turn it on.`,
    };
  } catch (error) {
    return { ok: false, message: failure(error, `Could not turn ${name} ${on ? 'on' : 'off'}.`) };
  }
}

/** Removes a site from the list. Jobs already found there stay on the Jobs page. */
export async function removeJobSite(id: string): Promise<ActionResult> {
  await requireSession();
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    await gateway.removeJobSite(parsed.data);
    revalidatePath('/sources');
    return { ok: true, message: 'Removed. Its jobs are still on the Jobs page.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not remove the site.') };
  }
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

/** The form fields an error can be put on. */
const ADD_INBOX_FIELDS = ['address', 'password', 'senders', 'host', 'port'] as const satisfies readonly (keyof AddEmailInboxFormInput)[];
const EDIT_INBOX_FIELDS = ['password', 'senders', 'host', 'port'] as const satisfies readonly (keyof EditEmailInboxFormInput)[];

/** Inboxes show on Sources and their status on Gateway. */
function revalidateInboxes(): void {
  revalidatePath('/sources');
  revalidatePath('/gateway');
}

/** Adds a job alert inbox. The gateway checks it at its next check and shows the result under Last checked. */
export async function addEmailInbox(input: AddEmailInboxFormInput): Promise<EmailInboxFormResult<AddEmailInboxFormInput>> {
  await requireSession();
  const parsed = addEmailInboxFormSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = ADD_INBOX_FIELDS.find((name) => name === issue?.path[0]);
    return { ok: false, message: issue?.message ?? 'Check the form.', ...(field ? { field } : {}) };
  }
  const { address, password, senders, customServer, host, port } = parsed.data;
  // With the fields hidden no server is sent: the gateway takes the one it knows for the address.
  const server = showsServerFields(address, customServer) ? { host: host.trim(), port: Number(port.trim()) } : {};
  try {
    const inbox = await gateway.addEmailInbox({ address, password, senders: toSenderList(senders), ...server });
    revalidateInboxes();
    return { ok: true, message: inbox.enabled ? `Added ${inbox.address}. The gateway checks it at its next check; see Last checked.` : `Added ${inbox.address}.` };
  } catch (error) {
    if (error instanceof GatewayError && error.code === 'CONFLICT') return { ok: false, field: 'address', message: error.message };
    return { ok: false, message: failure(error, 'Could not add the inbox.') };
  }
}

/** Saves an inbox's senders, server, and a new password when one is typed (empty keeps the saved one). */
export async function updateEmailInbox(id: string, input: EditEmailInboxFormInput): Promise<EmailInboxFormResult<EditEmailInboxFormInput>> {
  await requireSession();
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { ok: false, message: 'Unknown inbox.' };
  const parsed = editEmailInboxFormSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = EDIT_INBOX_FIELDS.find((name) => name === issue?.path[0]);
    return { ok: false, message: issue?.message ?? 'Check the form.', ...(field ? { field } : {}) };
  }
  const { password, senders, customServer, host, port } = parsed.data;
  // With the fields closed the saved server stays as it is.
  const server = customServer ? { host: host.trim(), port: Number(port.trim()) } : {};
  try {
    const inbox = await gateway.updateEmailInbox(parsedId.data, { senders: toSenderList(senders), ...server, ...(password ? { password } : {}) });
    revalidateInboxes();
    return { ok: true, message: password && inbox.enabled ? 'Saved. The gateway uses the new password at its next check; see Last checked.' : 'Saved.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the inbox.') };
  }
}

/** Turns checking an inbox on or off. Jobs already found through it stay. */
export async function setEmailInboxEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  await requireSession();
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown inbox.' };
  try {
    const inbox = await gateway.updateEmailInbox(parsed.data, { enabled });
    revalidateInboxes();
    return { ok: true, message: enabled ? `Checking ${inbox.address} again.` : `Stopped checking ${inbox.address}. It stays on the list.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the change.') };
  }
}

/** Removes an inbox and its saved password. Jobs already found through it stay on the Jobs page. */
export async function removeEmailInbox(id: string): Promise<ActionResult> {
  await requireSession();
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown inbox.' };
  try {
    await gateway.removeEmailInbox(parsed.data);
    revalidateInboxes();
    return { ok: true, message: 'Removed, with its saved password. Its jobs are still on the Jobs page.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not remove the inbox.') };
  }
}
