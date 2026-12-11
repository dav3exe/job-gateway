import 'server-only';
import { z } from 'zod';
import {
  capabilitiesSchema,
  chatPageSchema,
  chatSchema,
  dictationSchema,
  emailInboxListSchema,
  emailInboxSchema,
  healthSchema,
  instructionsSchema,
  jobSiteSchema,
  jobSchema,
  messageSchema,
  pageOf,
  savedInstructionsSchema,
  searchHitsSchema,
  summarySchema,
  type InstructionTarget,
  type SendPolicy,
  type SettableStatus, sweepSummarySchema, onboardingSchema, linkCodeSchema, chatAppResultSchema, type ChatApp } from '@/schemas/gateway.schema';
import { connection } from 'next/server';
import { gatewayEnv } from './env';

/** The gateway could not be reached or answered with an error. `message` is safe to show. */
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

const errorBody = z.object({ message: z.string(), code: z.string() });

/** Calls the local gateway API with its key. The key never leaves the server. */
async function call<T extends z.ZodType>(path: string, schema: T, init: RequestInit = {}): Promise<z.infer<T>> {
  // Gateway data is live and per-request: never fetch it while prerendering at build time.
  await connection();
  const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
  let response: Response;
  try {
    response = await fetch(`${GATEWAY_URL}${path}`, {
      ...init,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GatewayError('The gateway is not running.', 503, 'GATEWAY_DOWN');
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = errorBody.safeParse(body);
    throw new GatewayError(parsed.success ? parsed.data.message : `Gateway error ${String(response.status)}.`, response.status, parsed.success ? parsed.data.code : 'GATEWAY_ERROR');
  }
  const envelope = z.object({ data: z.unknown() }).parse(body);
  return schema.parse(envelope.data);
}

/** DELETE calls: the gateway answers 204 with no body, so they do not go through call(). */
async function remove(path: string): Promise<void> {
  await connection();
  const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
  const response = await fetch(`${GATEWAY_URL}${path}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${GATEWAY_API_KEY}` },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response) throw new GatewayError('The gateway is not running.', 503, 'GATEWAY_DOWN');
  if (!response.ok) {
    const parsed = errorBody.safeParse(await response.json().catch(() => null));
    throw new GatewayError(parsed.success ? parsed.data.message : `Gateway error ${String(response.status)}.`, response.status, parsed.success ? parsed.data.code : 'GATEWAY_ERROR');
  }
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** Most pages read for one whole list (200 each), so a broken cursor cannot loop forever. */
const MAX_LIST_PAGES = 25;

/**
 * Every item of a cursor-paged list, for pages that need the whole list at once (the For dropdown,
 * the Sources lists). `path` has no query string of its own; params go in `params`.
 * Past MAX_LIST_PAGES pages it stops: `truncated` is then true and `nextCursor` is where the rest begins,
 * so a page can say the list is not complete instead of showing it as whole.
 */
async function allPages<T extends z.ZodType>(
  path: string,
  item: T,
  params: Record<string, string | number | undefined> = {},
  /** Where to start: a `nextCursor` an earlier call returned with `truncated`, for the next batch. */
  from?: string,
): Promise<{ items: z.infer<T>[]; nextCursor: string | null; truncated: boolean }> {
  const items: z.infer<T>[] = [];
  let cursor: string | undefined = from;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const result = await call(`${path}${query({ ...params, limit: 200, cursor })}`, pageOf(item));
    items.push(...result.items);
    if (!result.nextCursor) return { items, nextCursor: null, truncated: false };
    cursor = result.nextCursor;
  }
  return { items, nextCursor: cursor ?? null, truncated: true };
}

export const gateway = {
  health: () => call('/api/health', healthSchema),
  capabilities: () => call('/api/capabilities', capabilitiesSchema),
  /** Counts per status; with `since` (an ISO time) also what was found and decided after it. */
  summary: (kind?: 'job' | 'opportunity', since?: string) => call(`/api/jobs/summary${query({ kind, since })}`, summarySchema),
  jobs: (params: { status?: string; source?: string; platform?: string; kind?: 'job' | 'opportunity'; draft?: string; sort?: 'created' | 'decided'; limit?: number; cursor?: string }) =>
    call(`/api/jobs${query(params)}`, pageOf(jobSchema)),
  job: (id: string) => call(`/api/jobs/${encodeURIComponent(id)}`, jobSchema),
  /** Approves the draft version you saw; your edits replace the agent's text. 409 if it changed meanwhile. */
  approveDraft: (id: string, body: { version: number; text?: string; subject?: string | null }) =>
    call(`/api/jobs/${encodeURIComponent(id)}/draft/approve`, jobSchema, { method: 'POST', body: JSON.stringify(body) }),
  requestDraftChanges: (id: string, body: { version: number; note: string }) =>
    call(`/api/jobs/${encodeURIComponent(id)}/draft/changes`, jobSchema, { method: 'POST', body: JSON.stringify(body) }),
  updateJob: (id: string, body: { status?: SettableStatus; note?: string | null }) =>
    call(`/api/jobs/${encodeURIComponent(id)}`, jobSchema, { method: 'PATCH', body: JSON.stringify(body) }),
  messages: (params: { role?: string; platform?: string; type?: string; q?: string; forwarded?: string; limit?: number; cursor?: string }) =>
    call(`/api/messages${query(params)}`, pageOf(messageSchema)),
  search: (params: { q: string; role?: string; platform?: string; limit?: number }) => call(`/api/search${query(params)}`, searchHitsSchema),
  /** Chats for the Messages list: `type` takes several kinds ("group,channel"), `sort=recent` puts the newest message first. */
  chats: (params: { monitored?: boolean; type?: string; role?: string; q?: string; platform?: string; sort?: 'created' | 'recent'; limit?: number; cursor?: string }) =>
    call(`/api/chats${query({ ...params, monitored: params.monitored === undefined ? undefined : String(params.monitored) })}`, chatPageSchema),
  chat: (id: string) => call(`/api/chats/${encodeURIComponent(id)}`, chatSchema),
  /** One chat's messages, newest first. */
  chatMessages: (id: string, params: { limit?: number; cursor?: string; before?: string } = {}) =>
    call(`/api/chats/${encodeURIComponent(id)}/messages${query(params)}`, pageOf(messageSchema)),
  /** Every watched chat (all pages), so none past the first 200 drops out of the For dropdown or Sources. */
  watchedChats: () => allPages('/api/chats', chatSchema, { monitored: 'true' }),
  /** Every group (all pages), matching the name and app when given. */
  groupChats: ({ from, ...params }: { q?: string; platform?: string; from?: string } = {}) => allPages('/api/chats', chatSchema, { type: 'group', ...params }, from),
  /** Every channel (all pages), matching the name and app when given. */
  channelChats: ({ from, ...params }: { q?: string; platform?: string; from?: string } = {}) => allPages('/api/chats', chatSchema, { type: 'channel', ...params }, from),
  /** Unwatched groups and channels whose name suggests jobs, each with its matchedWord, and how many there are. */
  suggestedChats: (params: { platform?: string } = {}) => call(`/api/chats${query({ suggested: 'true', type: 'group,channel', limit: 50, ...params })}`, chatPageSchema),
  updateChat: (id: string, body: { monitored?: boolean; role?: 'job_source' | 'self' | null; instructions?: string | null; sendPolicy?: SendPolicy | null }) =>
    call(`/api/chats/${encodeURIComponent(id)}`, chatSchema, { method: 'PATCH', body: JSON.stringify(body) }),
  /** Every job site (all pages). */
  jobSites: () => allPages('/api/sources', jobSiteSchema),
  addJobSite: (body: { url: string; searchFor?: string }) =>
    call('/api/sources', jobSiteSchema, { method: 'POST', body: JSON.stringify(body) }),
  updateJobSite: (id: string, body: { enabled?: boolean; searchFor?: string | null; name?: string; instructions?: string | null; sendPolicy?: SendPolicy | null; sweepEveryHours?: number }) =>
    call(`/api/sources/${encodeURIComponent(id)}`, jobSiteSchema, { method: 'PATCH', body: JSON.stringify(body) }),
  /** Sweep now: the site falls due at once and the agent's watcher is woken. */
  sweepJobSite: (id: string) => call(`/api/sources/${encodeURIComponent(id)}/sweep`, jobSiteSchema, { method: 'POST' }),
  sweepSummary: () => call('/api/sources/sweeps', sweepSummarySchema),
  /** Pause or resume reading WhatsApp or Telegram (owner key only); resuming catches up on what arrived meanwhile. */
  setChatAppPaused: (app: ChatApp, paused: boolean) =>
    call(`/api/session/${app}/${paused ? 'pause' : 'resume'}`, chatAppResultSchema, { method: 'POST' }),
  /** Where first-run setup stands (owner key only). */
  onboarding: () => call('/api/onboarding', onboardingSchema),
  /** The WhatsApp QR code to scan while one is waiting (owner key only, never cached). */
  linkCode: () => call('/api/session/link-code', linkCodeSchema),
  instructions: () => call('/api/instructions', instructionsSchema),
  /**
   * General instructions or one platform's, with the send setting (null follows the level above).
   * sendPolicy undefined leaves the stored setting as it is (JSON drops it).
   */
  setPlatformInstructions: (target: InstructionTarget, instructions: string | null, sendPolicy?: SendPolicy | null) =>
    call(`/api/instructions/${target}`, savedInstructionsSchema, { method: 'PUT', body: JSON.stringify({ instructions, sendPolicy }) }),
  /** Queues dictated text for the owner's agent to tidy. */
  queueDictation: (body: { text: string; subject?: string }) => call('/api/dictation', dictationSchema, { method: 'POST', body: JSON.stringify(body) }),
  dictation: (id: string) => call(`/api/dictation/${encodeURIComponent(id)}`, dictationSchema),
  removeJobSite: (id: string) => remove(`/api/sources/${encodeURIComponent(id)}`),
  /** Job alert inboxes (owner key only). Passwords go in, never come back. */
  emailInboxes: () => call('/api/email-accounts', emailInboxListSchema),
  addEmailInbox: (body: { address: string; password: string; host?: string; port?: number; senders?: string[] }) =>
    call('/api/email-accounts', emailInboxSchema, { method: 'POST', body: JSON.stringify(body) }),
  updateEmailInbox: (
    id: string,
    body: { password?: string; host?: string; port?: number; senders?: string[]; enabled?: boolean; instructions?: string | null; sendPolicy?: SendPolicy | null },
  ) =>
    call(`/api/email-accounts/${encodeURIComponent(id)}`, emailInboxSchema, { method: 'PATCH', body: JSON.stringify(body) }),
  removeEmailInbox: (id: string) => remove(`/api/email-accounts/${encodeURIComponent(id)}`),

  /**
   * Dictation: 16 kHz mono 16-bit audio to text, by the gateway's local Whisper model. Own fetch
   * because the body is binary and the first call loads the model, which takes longer than 10 s.
   */
  async transcribe(audio: ArrayBuffer): Promise<string> {
    await connection();
    const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
    const response = await fetch(`${GATEWAY_URL}/api/transcribe`, {
      method: 'POST',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}`, 'Content-Type': 'application/octet-stream' },
      body: audio,
      signal: AbortSignal.timeout(120_000),
    }).catch(() => null);
    if (!response) throw new GatewayError('The gateway is not running, or took too long to transcribe.', 503, 'GATEWAY_DOWN');
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = errorBody.safeParse(body);
      throw new GatewayError(parsed.success ? parsed.data.message : `Gateway error ${String(response.status)}.`, response.status, parsed.success ? parsed.data.code : 'GATEWAY_ERROR');
    }
    return z.object({ data: z.object({ text: z.string() }) }).parse(body).data.text;
  },

  /** Raw media bytes for the media route; returns null when the gateway has no file for it. */
  async media(messageId: string): Promise<{ body: ArrayBuffer; contentType: string } | null> {
    await connection();
    const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
    const response = await fetch(`${GATEWAY_URL}/api/messages/${encodeURIComponent(messageId)}/media`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}` },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response?.ok) return null;
    return { body: await response.arrayBuffer(), contentType: response.headers.get('content-type') ?? 'application/octet-stream' };
  },

  /**
   * A watched chat's picture or a job site's logo for the picture routes; null when there is none (or the
   * gateway is older and has no such route), so the page shows the icon instead.
   */
  async picture(kind: 'chats' | 'sources', id: string): Promise<{ body: ArrayBuffer; contentType: string } | null> {
    await connection();
    const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
    const path = kind === 'chats' ? `/api/chats/${encodeURIComponent(id)}/picture` : `/api/sources/${encodeURIComponent(id)}/logo`;
    const response = await fetch(`${GATEWAY_URL}${path}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    const contentType = response?.headers.get('content-type') ?? '';
    // The gateway only keeps PNG, JPEG, GIF, WebP and ICO; anything else is not passed on.
    if (!response?.ok || !/^image\/(png|jpeg|gif|webp|x-icon)(;|$)/.test(contentType)) return null;
    // The body can still fail after the headers (the gateway closes a response whose file read failed).
    const body = await response.arrayBuffer().catch(() => null);
    return body ? { body, contentType } : null;
  },
};
