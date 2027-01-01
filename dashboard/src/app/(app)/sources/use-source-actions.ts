'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { z } from 'zod';
import { useDataSource, useJobsApi, type DataSource } from '@/components/data-source';
import { GatewayError, type GatewayApi } from '@/lib/gateway-core';
import { inboxIsOn } from '@/lib/inboxes';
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
async function addJobSite(api: GatewayApi, input: JobSiteFormInput): Promise<JobSiteFormResult> {
  const parsed = jobSiteFormSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0] === 'searchFor' ? 'searchFor' : 'url';
    return { ok: false, field, message: issue?.message ?? 'Check the address.' };
  }
  const url = toWebUrl(parsed.data.url);
  if (!url) return { ok: false, field: 'url', message: 'Enter a web address, like indeed.com.' };
  try {
    const site = await api.addJobSite({ url, ...(parsed.data.searchFor ? { searchFor: parsed.data.searchFor } : {}) });
    const reader = site.sweptBy === 'gateway' && site.gatewayHelp !== false ? 'Job Gateway reads new listings itself and calls your agent for those.' : 'Your agent searches it the next time it looks for jobs.';
    return { ok: true, message: `Added ${site.name}. ${reader}` };
  } catch (error) {
    if (error instanceof GatewayError && error.code === 'CONFLICT') return { ok: false, field: 'url', message: 'That site is already on the list.' };
    if (error instanceof GatewayError && error.code === 'VALIDATION_ERROR') return { ok: false, field: 'url', message: 'That address could not be used.' };
    return { ok: false, message: failure(error, 'Could not add the site.') };
  }
}

/** Turns a site on or off for the agent; its jobs stay either way. */
async function setJobSiteEnabled(api: GatewayApi, id: string, enabled: boolean): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    const site = await api.updateJobSite(parsed.data, { enabled });
    return { ok: true, message: enabled ? `Watching ${site.name}.` : `Stopped watching ${site.name}. It stays on the list; the agent skips it.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the change.') };
  }
}

/** How often the agent sweeps a site, in hours. */
async function setSiteSweepHours(api: GatewayApi, id: string, hours: number): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success || !(SWEEP_HOURS as readonly number[]).includes(hours)) return { ok: false, message: 'Pick one of the listed intervals.' };
  try {
    const site = await api.updateJobSite(parsed.data, { sweepEveryHours: hours });
    return { ok: true, message: `${site.name} is searched every ${String(hours)} ${hours === 1 ? 'hour' : 'hours'}.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the interval.') };
  }
}

/** Who reads a site: the gateway helps (reads its feed or pages where allowed), or only the owner's agent. */
async function setSiteGatewayHelp(api: GatewayApi, id: string, gatewayHelp: boolean): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    const site = await api.updateJobSite(parsed.data, { gatewayHelp });
    return {
      ok: true,
      message: gatewayHelp ? `Job Gateway helps with ${site.name} from the next search.` : `Only your agent searches ${site.name} from now on.`,
    };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save who reads it.') };
  }
}

/** Wakes the agent to sweep a site now (also switches it back on if it was off). */
async function sweepSiteNow(api: GatewayApi, id: string, source: DataSource): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    const site = await api.sweepJobSite(parsed.data);
    if (source === 'hosted') return { ok: true, message: `${site.name} is searched in your agent’s next run.` };
    if (source === 'copy') return { ok: true, message: `Your agent is asked to search ${site.name} within the hour.` };
    if (site.sweptBy === 'gateway' && !site.handedBack) return { ok: true, message: `Job Gateway searches ${site.name} within a minute.` };
    return { ok: true, message: `Asked your agent to search ${site.name} now.` };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not ask for a search.') };
  }
}

/**
 * Starts or stops watching a WhatsApp chat. A newly watched group is a job source; stopping keeps
 * what was already stored. Watching starts from now: earlier posts in that chat are not fetched.
 */
async function setChatWatched(api: GatewayApi, id: string, watched: boolean): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown chat.' };
  try {
    const chat = await api.updateChat(parsed.data, watched ? { monitored: true, role: 'job_source' } : { monitored: false });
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
async function setChatAppOn(api: GatewayApi, app: ChatApp, on: boolean): Promise<ActionResult> {
  const parsed = chatAppSchema.safeParse(app);
  if (!parsed.success) return { ok: false, message: 'Unknown app.' };
  const name = parsed.data === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  try {
    await api.setChatAppPaused(parsed.data, !on);
    return {
      ok: true,
      message: on ? `${name} is on. Catching up on messages that arrived while it was paused.` : `${name} is paused. Nothing new is read until you turn it on.`,
    };
  } catch (error) {
    return { ok: false, message: failure(error, `Could not turn ${name} ${on ? 'on' : 'off'}.`) };
  }
}

/** Removes a site from the list. Jobs already found there stay on the Jobs page. */
async function removeJobSite(api: GatewayApi, id: string): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown site.' };
  try {
    await api.removeJobSite(parsed.data);
    return { ok: true, message: 'Removed. Its jobs are still on the Jobs page.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not remove the site.') };
  }
}



/** The form fields an error can be put on. */
const ADD_INBOX_FIELDS = ['address', 'password', 'use', 'senders', 'host', 'port'] as const satisfies readonly (keyof AddEmailInboxFormInput)[];
const EDIT_INBOX_FIELDS = ['password', 'senders', 'host', 'port'] as const satisfies readonly (keyof EditEmailInboxFormInput)[];

/** Adds a job alert inbox. The gateway checks it at its next check and shows the result under Last checked. */
async function addEmailInbox(api: GatewayApi, input: AddEmailInboxFormInput): Promise<EmailInboxFormResult<AddEmailInboxFormInput>> {
  const parsed = addEmailInboxFormSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = ADD_INBOX_FIELDS.find((name) => name === issue?.path[0]);
    return { ok: false, message: issue?.message ?? 'Check the form.', ...(field ? { field } : {}) };
  }
  const { address, password, use, senders, customServer, host, port } = parsed.data;
  // With the fields hidden no server is sent: the gateway takes the one it knows for the address.
  const server = showsServerFields(address, customServer) ? { host: host.trim(), port: Number(port.trim()) } : {};
  try {
    const inbox = await api.addEmailInbox({
      address,
      password,
      ...(use.alerts ? { senders: toSenderList(senders) } : { enabled: false }),
      ...(use.replies ? { checkReplies: true, ...(use.unnamed === undefined ? {} : { checkUnnamed: use.unnamed }) } : {}),
      ...server,
    });
    return { ok: true, message: `Added ${inbox.address}. The first check takes about a minute.` };
  } catch (error) {
    if (error instanceof GatewayError && error.code === 'CONFLICT') return { ok: false, field: 'address', message: error.message };
    return { ok: false, message: failure(error, 'Could not add the inbox.') };
  }
}

/** Saves an inbox's senders, server, and a new password when one is typed (empty keeps the saved one). */
async function updateEmailInbox(api: GatewayApi, id: string, input: EditEmailInboxFormInput): Promise<EmailInboxFormResult<EditEmailInboxFormInput>> {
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
    const inbox = await api.updateEmailInbox(parsedId.data, { senders: toSenderList(senders), ...server, ...(password ? { password } : {}) });
    return { ok: true, message: password && inboxIsOn(inbox) ? 'Saved. Checking the inbox with the new password now.' : 'Saved.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the inbox.') };
  }
}

/** Saves what an inbox is used for. Jobs already found through it stay, and so do recorded answers. */
async function setEmailInboxUse(api: GatewayApi, id: string, use: { alerts: boolean; replies?: boolean; unnamed?: boolean }): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown inbox.' };
  try {
    const inbox = await api.updateEmailInbox(parsed.data, { enabled: use.alerts, ...(use.replies === undefined ? {} : { checkReplies: use.replies }), ...(use.unnamed === undefined ? {} : { checkUnnamed: use.unnamed }) });
    return { ok: true, message: inboxIsOn(inbox) ? 'Saved.' : 'Saved. Job Gateway no longer checks this inbox, and it stays on the list.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not save the change.') };
  }
}

/** Removes an inbox and its saved password. Jobs already found through it stay on the Jobs page. */
async function removeEmailInbox(api: GatewayApi, id: string): Promise<ActionResult> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: 'Unknown inbox.' };
  try {
    await api.removeEmailInbox(parsed.data);
    return { ok: true, message: 'Removed, with its saved password. Its jobs are still on the Jobs page.' };
  } catch (error) {
    return { ok: false, message: failure(error, 'Could not remove the inbox.') };
  }
}

/**
 * The Sources page's changes, sent from the browser to the gateway (H4), or to our server for an account without
 * one. After each one every gateway query is refetched (counts, setup, the top bar's state all depend on sources).
 * Nothing rendered on the server shows sources, so the page is not rendered again there.
 */
export function useSourceActions() {
  const client = useQueryClient();
  const api = useJobsApi();
  const source = useDataSource();
  return useMemo(() => {
    const thenRefresh =
      <A extends unknown[], R>(action: (api: GatewayApi, ...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        try {
          return await action(api, ...args);
        } finally {
          await client.invalidateQueries({ queryKey: gatewayKeys.all });
        }
      };
    return {
      addJobSite: thenRefresh(addJobSite),
      setJobSiteEnabled: thenRefresh(setJobSiteEnabled),
      setSiteSweepHours: thenRefresh(setSiteSweepHours),
      setSiteGatewayHelp: thenRefresh(setSiteGatewayHelp),
      sweepSiteNow: thenRefresh((to, id: string) => sweepSiteNow(to, id, source)),
      removeJobSite: thenRefresh(removeJobSite),
      setChatWatched: thenRefresh(setChatWatched),
      setChatAppOn: thenRefresh(setChatAppOn),
      addEmailInbox: thenRefresh(addEmailInbox),
      updateEmailInbox: thenRefresh(updateEmailInbox),
      setEmailInboxUse: thenRefresh(setEmailInboxUse),
      removeEmailInbox: thenRefresh(removeEmailInbox),
    };
  }, [api, client, source]);
}
