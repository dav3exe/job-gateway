'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { z } from 'zod';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { gatewayKeys } from '@/lib/query-keys';
import { jobSiteFormSchema, toWebUrl, type JobSiteFormInput, type JobSiteFormResult } from '@/schemas/job-site.schema';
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
async function addJobSite(input: JobSiteFormInput): Promise<JobSiteFormResult> {
  const parsed = jobSiteFormSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0] === 'searchFor' ? 'searchFor' : 'url';
    return { ok: false, field, message: issue?.message ?? 'Check the address.' };
  }
  const url = toWebUrl(parsed.data.url);
  if (!url) return { ok: false, field: 'url', message: 'Enter a web address, like indeed.com.' };
  try {
    const site = await browserGateway.addJobSite({ url, ...(parsed.data.searchFor ? { searchFor: parsed.data.searchFor } : {}) });
    return { ok: true, message: `Added ${site.name}. Your agent searches it the next time it looks for jobs.` };
  } catch (error) {
    if (error instanceof GatewayError && error.code === 'CONFLICT') return { ok: false, field: 'url', message: 'That site is already on the list.' };
    if (error instanceof GatewayError && error.code === 'VALIDATION_ERROR') return { ok: false, field: 'url', message: 'The gateway could not use that address.' };
    return { ok: false, message: failure(error, 'Could not add the site.') };
  }
}

/** Turns a site on or off for the agent; its jobs stay either way. */
async function setJobSiteEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    const site = await browserGateway.updateJobSite(parsed.data, { enabled });
    return { ok: true, message: enabled ? `Watching ${site.name}.` : `Stopped watching ${site.name}. It stays on the list; the agent skips it.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the change.') };
  }
}

/** How often the agent sweeps a site, in hours. */
async function setSiteSweepHours(id: string, hours: number): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success || !(SWEEP_HOURS as readonly number[]).includes(hours)) return { ok: false, message: 'Pick one of the listed intervals.' };
  try {
    const site = await browserGateway.updateJobSite(parsed.data, { sweepEveryHours: hours });
    return { ok: true, message: `${site.name} is swept every ${String(hours)} ${hours === 1 ? 'hour' : 'hours'}.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the interval.') };
  }
}

/** Wakes the agent to sweep a site now (also switches it back on if it was off). */
async function sweepSiteNow(id: string): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    const site = await browserGateway.sweepJobSite(parsed.data);
    return { ok: true, message: `Asked your agent to sweep ${site.name} now.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not ask for a sweep.') };
  }
}

/**
 * Starts or stops watching a WhatsApp chat. A newly watched group is a job source; stopping keeps
 * what was already stored. Watching starts from now: earlier posts in that chat are not fetched.
 */
async function setChatWatched(id: string, watched: boolean): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown chat.' };
  try {
    const chat = await browserGateway.updateChat(parsed.data, watched ? { monitored: true, role: 'job_source' } : { monitored: false });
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
async function setChatAppOn(app: ChatApp, on: boolean): Promise<ActionResult> {
  const parsed = chatAppSchema.safeParse(app);
  if (!parsed.success) return { ok: false, message: 'Unknown app.' };
  const name = parsed.data === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  try {
    await browserGateway.setChatAppPaused(parsed.data, !on);
    return {
      ok: true,
      message: on ? `${name} is on. Catching up on messages that arrived while it was paused.` : `${name} is paused. Nothing new is read until you turn it on.`,
    };
  } catch (error) {
    return { ok: false, message: failure(error, `Could not turn ${name} ${on ? 'on' : 'off'}.`) };
  }
}

/** Removes a site from the list. Jobs already found there stay on the Jobs page. */
async function removeJobSite(id: string): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    await browserGateway.removeJobSite(parsed.data);
    return { ok: true, message: 'Removed. Its jobs are still on the Jobs page.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not remove the site.') };
  }
}



/** The form fields an error can be put on. */
const ADD_INBOX_FIELDS = ['address', 'password', 'senders', 'host', 'port'] as const satisfies readonly (keyof AddEmailInboxFormInput)[];
const EDIT_INBOX_FIELDS = ['password', 'senders', 'host', 'port'] as const satisfies readonly (keyof EditEmailInboxFormInput)[];

/** Adds a job alert inbox. The gateway checks it at its next check and shows the result under Last checked. */
async function addEmailInbox(input: AddEmailInboxFormInput): Promise<EmailInboxFormResult<AddEmailInboxFormInput>> {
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
    const inbox = await browserGateway.addEmailInbox({ address, password, senders: toSenderList(senders), ...server });
    return { ok: true, message: inbox.enabled ? `Added ${inbox.address}. The gateway checks it at its next check; see Last checked.` : `Added ${inbox.address}.` };
  } catch (error) {
    if (error instanceof GatewayError && error.code === 'CONFLICT') return { ok: false, field: 'address', message: error.message };
    return { ok: false, message: failure(error, 'Could not add the inbox.') };
  }
}

/** Saves an inbox's senders, server, and a new password when one is typed (empty keeps the saved one). */
async function updateEmailInbox(id: string, input: EditEmailInboxFormInput): Promise<EmailInboxFormResult<EditEmailInboxFormInput>> {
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
    const inbox = await browserGateway.updateEmailInbox(parsedId.data, { senders: toSenderList(senders), ...server, ...(password ? { password } : {}) });
    return { ok: true, message: password && inbox.enabled ? 'Saved. The gateway uses the new password at its next check; see Last checked.' : 'Saved.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the inbox.') };
  }
}

/** Turns checking an inbox on or off. Jobs already found through it stay. */
async function setEmailInboxEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown inbox.' };
  try {
    const inbox = await browserGateway.updateEmailInbox(parsed.data, { enabled });
    return { ok: true, message: enabled ? `Checking ${inbox.address} again.` : `Stopped checking ${inbox.address}. It stays on the list.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the change.') };
  }
}

/** Removes an inbox and its saved password. Jobs already found through it stay on the Jobs page. */
async function removeEmailInbox(id: string): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown inbox.' };
  try {
    await browserGateway.removeEmailInbox(parsed.data);
    return { ok: true, message: 'Removed, with its saved password. Its jobs are still on the Jobs page.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not remove the inbox.') };
  }
}

/**
 * The Sources page's changes, sent from the browser with this browser's paired secret (H4). After each
 * one every gateway query is refetched (counts, setup, the top bar's state all depend on sources), and the
 * server-rendered parts are refreshed while some still read the gateway on the server.
 */
export function useSourceActions() {
  const client = useQueryClient();
  const router = useRouter();
  return useMemo(() => {
    const thenRefresh =
      <A extends unknown[], R>(action: (...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        try {
          return await action(...args);
        } finally {
          await client.invalidateQueries({ queryKey: gatewayKeys.all });
          router.refresh();
        }
      };
    return {
      addJobSite: thenRefresh(addJobSite),
      setJobSiteEnabled: thenRefresh(setJobSiteEnabled),
      setSiteSweepHours: thenRefresh(setSiteSweepHours),
      sweepSiteNow: thenRefresh(sweepSiteNow),
      removeJobSite: thenRefresh(removeJobSite),
      setChatWatched: thenRefresh(setChatWatched),
      setChatAppOn: thenRefresh(setChatAppOn),
      addEmailInbox: thenRefresh(addEmailInbox),
      updateEmailInbox: thenRefresh(updateEmailInbox),
      setEmailInboxEnabled: thenRefresh(setEmailInboxEnabled),
      removeEmailInbox: thenRefresh(removeEmailInbox),
    };
  }, [client, router]);
}
