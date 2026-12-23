import { z } from 'zod';
import { createGatewayApi, dataFrom, errorFrom, GatewayError } from './gateway-core';
import { clearPairing, readPairing } from './gateway-pairing';
import { retentionStatusSchema } from '@/schemas/retention.schema';
import type { SkillPackage } from '@/schemas/skill.schema';

/**
 * The gateway called from the browser with this browser's paired secret, for pages whose data is fetched
 * on the client (H4 in docs/plans/hosted-dashboard.md). The gateway must list this site's origin in its
 * DASHBOARD_ORIGINS. Use it through React Query (see `query-keys.ts`), not on its own in an effect.
 */

/** The gateway on this computer. The port is fixed at 4100 (the plan's CSP names it); a local build may override it. */
export const GATEWAY_URL = process.env.NEXT_PUBLIC_GATEWAY_URL ?? 'http://127.0.0.1:4100';

const NOT_ANSWERING = 'Your gateway is not answering.';

async function send(path: string, init: RequestInit, timeoutMs = 10_000): Promise<Response> {
  const secret = readPairing()?.secret;
  const headers = new Headers(init.headers);
  if (secret) headers.set('Authorization', `Bearer ${secret}`);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${GATEWAY_URL}${path}`, { ...init, headers, cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // Not running, blocked by the browser, or this site is not in DASHBOARD_ORIGINS: a page cannot tell these apart.
    throw new GatewayError(NOT_ANSWERING, 503, 'GATEWAY_DOWN');
  }
  // The gateway no longer knows this secret (the browser was removed in its window): pair again.
  if (response.status === 401 && secret) clearPairing();
  return response;
}

async function call<T extends z.ZodType>(path: string, schema: T, init: RequestInit = {}, timeoutMs?: number): Promise<z.infer<T>> {
  const response = await send(path, init, timeoutMs);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw errorFrom(response.status, body);
  return dataFrom(body, schema);
}

async function remove(path: string): Promise<void> {
  const response = await send(path, { method: 'DELETE' });
  if (!response.ok) throw errorFrom(response.status, await response.json().catch(() => null));
}

const pairingStartSchema = z.object({ pairingId: z.string(), expiresAt: z.string() });
/** `gatewayId` is the gateway's own id (older gateways do not send it). */
const pairingConfirmSchema = z.object({ device: z.object({ id: z.string(), name: z.string() }), secret: z.string(), gatewayId: z.string().optional() });
const accountLinkSchema = z.object({ required: z.boolean(), linked: z.boolean() });
const websiteSyncSchema = z.object({
  available: z.boolean(),
  state: z.enum(['off', 'removed', 'starting', 'on']),
  syncedAt: z.iso.datetime().nullable(),
  problem: z.string().nullable(),
});
export type WebsiteSync = z.infer<typeof websiteSyncSchema>;
/** Where one skill stands for this owner's agent (S2), as the gateway keeps it. */
const skillStateSchema = z.object({
  slug: z.string(),
  offerId: z.string(),
  action: z.enum(['install', 'remove']),
  status: z.enum(['offered', 'installed', 'removed', 'declined', 'failed']),
  version: z.number(),
  installedVersion: z.number().nullable(),
  name: z.string(),
  note: z.string().nullable(),
  offeredAt: z.string(),
  reportedAt: z.string().nullable(),
});
export type SkillState = z.infer<typeof skillStateSchema>;
/** A notice from our team (A2), as the gateway keeps it. */
const noticeSchema = z.object({ id: z.string(), title: z.string(), body: z.string(), postedAt: z.string(), readAt: z.string().nullable() });
/** A skill can be 300,000 bytes: offering one may take longer than an ordinary call on a busy computer. */
const OFFER_TIMEOUT_MS = 30_000;
const fileLinksSchema = z.object({ items: z.array(z.object({ kind: z.string(), id: z.string(), url: z.string(), expiresAt: z.string() })) });

export type FileKind = 'message-media' | 'chat-picture' | 'source-logo' | 'application-capture';

/** Links asked for in the same moment (every picture on a page as it mounts) go to the gateway as one request. */
const BATCH_MS = 10;
/** The gateway takes up to 200 files a request. */
const BATCH_MAX = 200;
let pending: { kind: FileKind; id: string; resolve: (url: string | null) => void; reject: (error: unknown) => void }[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function flushFileLinks(): void {
  flushTimer = undefined;
  const asked = pending;
  pending = [];
  for (let start = 0; start < asked.length; start += BATCH_MAX) {
    const chunk = asked.slice(start, start + BATCH_MAX);
    const files = [...new Map(chunk.map((item) => [`${item.kind}:${item.id}`, { kind: item.kind, id: item.id }])).values()];
    browserGateway.fileLinks(files).then(
      (links) => {
        for (const item of chunk) item.resolve(links.get(`${item.kind}:${item.id}`) ?? null);
      },
      (error: unknown) => {
        for (const item of chunk) item.reject(error);
      },
    );
  }
}

/** A first clean-up of a large history can take a while; the page waits for it rather than report a false failure. */
const CLEAN_UP_TIMEOUT_MS = 120_000;

export const browserGateway = {
  ...createGatewayApi(call, remove),

  /** Saves how long messages are kept (0 never deletes); the gateway applies a shorter window at once. */
  setRetention: (days: number) =>
    call('/api/settings/retention', retentionStatusSchema, { method: 'PUT', body: JSON.stringify({ days }) }, CLEAN_UP_TIMEOUT_MS),
  /** Runs the clean-up now; 409 while one is running or when messages are never deleted. */
  cleanMessagesNow: () => call('/api/settings/retention/run', retentionStatusSchema, { method: 'POST' }, CLEAN_UP_TIMEOUT_MS),

  /**
   * Whether the gateway answers this site at all, without a secret: any HTTP answer means it runs and lets
   * this origin in; a network failure means it is off, blocked, or this origin is not allowed. HEAD on the
   * open guide route, so nothing is read and no 401 shows in the console.
   */
  async reachable(): Promise<boolean> {
    try {
      await fetch(`${GATEWAY_URL}/api/guide`, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(5_000) });
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Turns recorded audio (16 kHz mono 16-bit PCM) into text with the gateway's local Whisper model. The audio
   * goes only to the owner's own gateway. Transcribing can take a while on a slow computer, hence the long wait.
   */
  async transcribe(audio: ArrayBuffer): Promise<string> {
    const response = await send('/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: audio }, 120_000);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw errorFrom(response.status, body);
    return dataFrom(body, z.object({ text: z.string() })).text;
  },

  /** Asks the gateway to show a pairing code in its own window. Open route; the code never comes back here. */
  pairStart: (name: string) => call('/api/pair/start', pairingStartSchema, { method: 'POST', body: JSON.stringify({ name }) }),
  /** Trades the code the owner typed for this browser's secret. */
  pairConfirm: (pairingId: string, code: string) => call('/api/pair/confirm', pairingConfirmSchema, { method: 'POST', body: JSON.stringify({ pairingId, code }) }),

  /** Tells the desktop app whether this browser shows the website's notifications, so it does not repeat them. */
  setBrowserPush: async (pushOn: boolean): Promise<void> => {
    const response = await send('/api/devices/current', { method: 'PUT', body: JSON.stringify({ pushOn }) });
    if (!response.ok) throw errorFrom(response.status, await response.json().catch(() => null));
  },

  /** Whether this gateway needs an account before its agent may work, and has one (404 from gateways older than M1-A). */
  accountLink: () => call('/api/account-link', accountLinkSchema),
  /** Hands the gateway the signed note from POST /api/gateways. */
  setAccountLink: (token: string) => call('/api/account-link', accountLinkSchema, { method: 'PUT', body: JSON.stringify({ token }) }),

  /** The copy of website jobs this gateway keeps in the account (404 from gateways older than M1-4). */
  websiteSync: () => call('/api/website-sync', websiteSyncSchema),
  /** Hands the gateway the key from startCopy, which starts its first sync. */
  startWebsiteSync: (key: string) => call('/api/website-sync', websiteSyncSchema, { method: 'PUT', body: JSON.stringify({ key }) }),
  stopWebsiteSync: () => remove('/api/website-sync'),

  /** Where each skill offered to the agent stands (404 from gateways older than S2). */
  skillStates: () => call('/api/skills', z.object({ items: z.array(skillStateSchema) })).then((data) => data.items),
  /** Offers a published skill to the owner's agent, which explains it and asks them before setting it up. */
  offerSkill: (skill: SkillPackage) => call('/api/skills/offers', skillStateSchema, { method: 'POST', body: JSON.stringify(skill) }, OFFER_TIMEOUT_MS),
  /** Asks the agent to remove a skill it has; it asks the owner again first. */
  removeSkill: (slug: string) => call(`/api/skills/${encodeURIComponent(slug)}/removal`, skillStateSchema, { method: 'POST' }),

  /** The live notices from our team, newest first (404 from gateways older than A2). */
  notices: () => call('/api/notices', z.object({ items: z.array(noticeSchema) })).then((data) => data.items),

  /** 60-second links for files an <img> or <audio> shows, which cannot send the secret themselves. */
  async fileLinks(files: { kind: FileKind; id: string }[]): Promise<Map<string, string>> {
    const { items } = await call('/api/file-links', fileLinksSchema, { method: 'POST', body: JSON.stringify({ files }) });
    return new Map(items.map((item) => [`${item.kind}:${item.id}`, `${GATEWAY_URL}${item.url}`]));
  },

  /** One file's 60-second link, sent together with any others asked for at the same moment. */
  fileLink(kind: FileKind, id: string): Promise<string | null> {
    return new Promise((resolve, reject) => {
      pending.push({ kind, id, resolve, reject });
      flushTimer ??= setTimeout(flushFileLinks, BATCH_MS);
    });
  },
};
