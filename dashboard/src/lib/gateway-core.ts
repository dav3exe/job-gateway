import { z } from 'zod';
import {
  capabilitiesSchema,
  chatAppResultSchema,
  chatPageSchema,
  chatSchema,
  dictationSchema,
  emailInboxListSchema,
  emailInboxSchema,
  healthSchema,
  instructionsSchema,
  expectedRepliesSchema,
  repliesSchema,
  type ReplyResult,
  jobHistorySchema,
  jobPageSchema,
  jobSchema,
  jobSiteSchema,
  linkCodeSchema,
  messageSchema,
  onboardingSchema,
  pageOf,
  savedInstructionsSchema,
  searchHitsSchema,
  summarySchema,
  sweepSummarySchema,
  type ChatApp,
  type InstructionTarget,
  type JobOutcome,
  type SendPolicy,
  type SettableStatus,
} from '@/schemas/gateway.schema';
import { noteSchema, notesSchema, notesSeenSchema, type NoteScope } from '@/schemas/note.schema';
import { profileChangesSchema, profileSchema, type DocumentKind, type ProfileData } from '@/schemas/profile.schema';
import { retentionPreviewSchema, retentionStatusSchema } from '@/schemas/retention.schema';

/**
 * The gateway's API, shared by the server client (`gateway.ts`, the owner key) and the browser client
 * (`gateway-browser.ts`, this browser's paired secret). Each passes in how it sends a request; the paths,
 * parameters and response schemas live here once.
 */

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

/** The error a failed response carries, in the gateway's words when it gave them. */
export function errorFrom(status: number, body: unknown): GatewayError {
  const parsed = errorBody.safeParse(body);
  return new GatewayError(parsed.success ? parsed.data.message : `Gateway error ${String(status)}.`, status, parsed.success ? parsed.data.code : 'GATEWAY_ERROR');
}

/** The `{ data }` of a successful response, checked against its schema. */
export function dataFrom<T extends z.ZodType>(body: unknown, schema: T): z.infer<T> {
  return schema.parse(z.object({ data: z.unknown() }).parse(body).data);
}

export function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** Sends one JSON request and returns its checked `data`. */
export type GatewayCall = <T extends z.ZodType>(path: string, schema: T, init?: RequestInit) => Promise<z.infer<T>>;
/** DELETE calls: the gateway answers 204 with no body. */
export type GatewayRemove = (path: string) => Promise<void>;

/** Most pages read for one whole list (200 each), so a broken cursor cannot loop forever. */
const MAX_LIST_PAGES = 25;

export function createGatewayApi(call: GatewayCall, remove: GatewayRemove) {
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

  return {
    health: () => call('/api/health', healthSchema),
    capabilities: () => call('/api/capabilities', capabilitiesSchema),
    /** Counts per status; with `since` (an ISO time) also what was found and decided after it. */
    summary: (kind?: 'job' | 'opportunity', since?: string) => call(`/api/jobs/summary${query({ kind, since })}`, summarySchema),
    jobs: (params: { status?: string; source?: string; platform?: string; kind?: 'job' | 'opportunity'; draft?: string; sort?: 'created' | 'decided'; limit?: number; cursor?: string }) =>
      call(`/api/jobs${query(params)}`, jobPageSchema),
    job: (id: string) => call(`/api/jobs/${encodeURIComponent(id)}`, jobSchema),
    /** Approves the draft version you saw; your edits replace the agent's text. 409 if it changed meanwhile. */
    approveDraft: (id: string, body: { version: number; text?: string; subject?: string | null }) =>
      call(`/api/jobs/${encodeURIComponent(id)}/draft/approve`, jobSchema, { method: 'POST', body: JSON.stringify(body) }),
    requestDraftChanges: (id: string, body: { version: number; note: string }) =>
      call(`/api/jobs/${encodeURIComponent(id)}/draft/changes`, jobSchema, { method: 'POST', body: JSON.stringify(body) }),
    updateJob: (id: string, body: { status?: SettableStatus; note?: string | null }) =>
      call(`/api/jobs/${encodeURIComponent(id)}`, jobSchema, { method: 'PATCH', body: JSON.stringify(body) }),
    /** How the application went (null takes it back); the same outcome with `at` corrects its date. */
    setJobOutcome: (id: string, body: { outcome: JobOutcome | null; at?: string }) =>
      call(`/api/jobs/${encodeURIComponent(id)}/outcome`, jobSchema, { method: 'PUT', body: JSON.stringify(body) }),
    jobHistory: (id: string) => call(`/api/jobs/${encodeURIComponent(id)}/history`, jobHistorySchema),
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
    addJobSite: (body: { url: string; searchFor?: string }) => call('/api/sources', jobSiteSchema, { method: 'POST', body: JSON.stringify(body) }),
    updateJobSite: (id: string, body: { enabled?: boolean; searchFor?: string | null; name?: string; instructions?: string | null; sendPolicy?: SendPolicy | null; sweepEveryHours?: number; gatewayHelp?: boolean }) =>
      call(`/api/sources/${encodeURIComponent(id)}`, jobSiteSchema, { method: 'PATCH', body: JSON.stringify(body) }),
    /** Sweep now: the site falls due at once and the agent's watcher is woken. */
    sweepJobSite: (id: string) => call(`/api/sources/${encodeURIComponent(id)}/sweep`, jobSiteSchema, { method: 'POST' }),
    sweepSummary: () => call('/api/sources/sweeps', sweepSummarySchema),
    /** Pause or resume reading WhatsApp or Telegram (owner key only); resuming catches up on what arrived meanwhile. */
    setChatAppPaused: (app: ChatApp, paused: boolean) => call(`/api/session/${app}/${paused ? 'pause' : 'resume'}`, chatAppResultSchema, { method: 'POST' }),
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
    /** Who the owner is waiting to hear from (owner key only). */
    expectedReplies: () => call('/api/replies/expected', expectedRepliesSchema),
    /** Emails that may answer an application and that nobody has answered yet, oldest first. */
    replies: () => call('/api/replies', repliesSchema),
    answerReply: (id: string, body: { result: ReplyResult; jobId?: string }) => call(`/api/replies/${encodeURIComponent(id)}/report`, z.unknown(), { method: 'POST', body: JSON.stringify(body) }),
    /** Which job an email is about; null when it is not about the one it was matched to. */
    setReplyJob: (id: string, jobId: string | null) => call(`/api/replies/${encodeURIComponent(id)}/job`, z.unknown(), { method: 'PUT', body: JSON.stringify({ jobId }) }),
    addEmailInbox: (body: { address: string; password: string; host?: string; port?: number; senders?: string[]; enabled?: boolean; checkReplies?: boolean; checkUnnamed?: boolean }) =>
      call('/api/email-accounts', emailInboxSchema, { method: 'POST', body: JSON.stringify(body) }),
    updateEmailInbox: (
      id: string,
      body: { password?: string; host?: string; port?: number; senders?: string[]; enabled?: boolean; checkReplies?: boolean; checkUnnamed?: boolean; instructions?: string | null; sendPolicy?: SendPolicy | null },
    ) => call(`/api/email-accounts/${encodeURIComponent(id)}`, emailInboxSchema, { method: 'PATCH', body: JSON.stringify(body) }),
    removeEmailInbox: (id: string) => remove(`/api/email-accounts/${encodeURIComponent(id)}`),
    /** How the owner likes things done, for every agent. */
    notes: () => call('/api/notes', notesSchema),
    addNote: (note: { text: string; scope: NoteScope }) => call('/api/notes', noteSchema, { method: 'POST', body: JSON.stringify(note) }),
    updateNote: (id: string, note: { text: string; scope: NoteScope }) => call(`/api/notes/${encodeURIComponent(id)}`, noteSchema, { method: 'PATCH', body: JSON.stringify(note) }),
    removeNote: (id: string) => call(`/api/notes/${encodeURIComponent(id)}/remove`, noteSchema, { method: 'POST', body: JSON.stringify({}) }),
    restoreNote: (id: string) => call(`/api/notes/${encodeURIComponent(id)}/restore`, noteSchema, { method: 'POST' }),
    markNotesSeen: () => call('/api/notes/seen', notesSeenSchema, { method: 'POST' }),
    /** The owner's profile for job applications. */
    profile: () => call('/api/profile', profileSchema),
    updateProfile: (changes: Partial<ProfileData>) => call('/api/profile', profileSchema, { method: 'PATCH', body: JSON.stringify(changes) }),
    checkProfile: () => call('/api/profile/check', profileSchema, { method: 'POST', body: JSON.stringify({}) }),
    /** What agents changed in it (owner key only). */
    profileChanges: () => call('/api/profile/changes', profileChangesSchema),
    undoProfileChange: (id: string) => call(`/api/profile/changes/${encodeURIComponent(id)}/undo`, profileSchema, { method: 'POST' }),
    addProfileDocument: (kind: DocumentKind, file: File) =>
      call(`/api/profile/documents${query({ kind, fileName: file.name })}`, profileSchema, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } }),
    makeMainCv: (id: string) => call(`/api/profile/documents/${encodeURIComponent(id)}`, profileSchema, { method: 'PATCH', body: JSON.stringify({ isMain: true }) }),
    removeProfileDocument: (id: string) => call(`/api/profile/documents/${encodeURIComponent(id)}`, profileSchema, { method: 'DELETE' }),
    /** How long messages are kept, and the last and next clean-up (owner key only). */
    retention: () => call('/api/settings/retention', retentionStatusSchema),
    /** What saving this window would delete now. */
    retentionPreview: (days: number) => call(`/api/settings/retention/preview${query({ days })}`, retentionPreviewSchema),
  };
}

export type GatewayApi = ReturnType<typeof createGatewayApi>;
