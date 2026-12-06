/**
 * For an agent that can run a background command and be woken by its output (for example Claude
 * Code's Monitor tool): prints one line each time there is something to do.
 *
 *   npm run agent:watch       dictations to tidy, new jobs, and drafts the owner approved or sent back
 *   npm run dictation:watch   dictations only
 *   npm run jobs:watch        new jobs and drafts only
 *
 * Dictations get a line each at once (the owner waits 3 minutes). New jobs are grouped into one line
 * every 30 seconds, so a busy channel does not wake the agent for every post. On start and after a
 * reconnect it reports what is already waiting, since the event stream has no replay. An outage is
 * one line when it starts and one when the gateway is back, since every line wakes the agent.
 * Uses the agent key from .env (API_KEY if there is none); never prints it or any message text.
 */
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { loadEnv } from '../src/config/env.js';

const { values } = parseArgs({ options: { only: { type: 'string' } } });
const only = z.enum(['dictation', 'jobs']).optional().parse(values.only);
const watchDictations = only !== 'jobs';
const watchJobs = only !== 'dictation';

const env = loadEnv();
const key = env.AGENT_API_KEY ?? env.API_KEY;
const base = `http://${env.HOST === '0.0.0.0' ? '127.0.0.1' : env.HOST}:${String(env.PORT)}`;
const headers = { Authorization: `Bearer ${key}` };
const RETRY_MS = 5000;
const JOB_BATCH_MS = 30_000;

const waitingBody = z.object({ data: z.array(z.object({ id: z.string(), subject: z.string().nullable() })) });
const summaryBody = z.object({ data: z.object({ new: z.number() }) });
const pageBody = z.object({ data: z.object({ items: z.array(z.object({ id: z.string() })), nextCursor: z.string().nullable() }) });
const draftEvent = z.object({ jobId: z.string(), draftVersion: z.number() });
const dictationEvent = z.object({ dictationId: z.string() });
const jobEvent = z.object({ jobId: z.string(), source: z.string().nullable() });

const say = (line: string) => {
  console.log(`[${new Date().toLocaleTimeString()}] ${line}`);
};

const TIDY = 'Tidy it with list_dictations and submit_dictation (HTTP: GET /api/dictation, PUT /api/dictation/<id>).';
const WORK = 'Work them with list_jobs status "new" (HTTP: GET /api/jobs?status=new).';
const SEND = 'Send exactly its draft.text, then mark_draft_sent with its draft.version and update_job (HTTP: POST /api/jobs/<id>/draft/sent).';
const REWRITE = 'Read draft.note, rewrite it and save_draft again (HTTP: PUT /api/jobs/<id>/draft).';

/** New jobs seen since the last line, by source (job_source, self, website). */
let pendingJobs = new Map<string, number>();
let flushTimer: NodeJS.Timeout | undefined;
/** True while the gateway is unreachable, so the outage is announced once. */
let down = false;

function flushJobs(): void {
  flushTimer = undefined;
  const total = [...pendingJobs.values()].reduce((sum, count) => sum + count, 0);
  if (total === 0) return;
  const parts = [...pendingJobs.entries()].map(([source, count]) => `${source} ${String(count)}`).join(', ');
  pendingJobs = new Map();
  say(`${String(total)} new ${total === 1 ? 'job' : 'jobs'} (${parts}). ${WORK}`);
}

function noteJob(source: string | null): void {
  const name = source ?? 'unknown';
  pendingJobs.set(name, (pendingJobs.get(name) ?? 0) + 1);
  flushTimer ??= setTimeout(flushJobs, JOB_BATCH_MS);
}

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(`${base}${path}`, { headers });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return response.json();
}

/** What is already waiting when the watcher starts or reconnects. */
async function announceWaiting(): Promise<void> {
  if (watchDictations) {
    const body = waitingBody.parse(await getJson('/api/dictation'));
    for (const item of body.data) say(`dictation waiting: ${item.id}${item.subject ? ` (${item.subject})` : ''}. ${TIDY}`);
  }
  if (watchJobs) {
    const waiting = summaryBody.parse(await getJson('/api/jobs/summary')).data.new;
    if (waiting > 0) say(`${String(waiting)} ${waiting === 1 ? 'job is' : 'jobs are'} waiting with status "new". ${WORK}`);
    // Drafts the owner approved or sent back while nobody was listening (events are not replayed).
    for (const [state, todo] of [['approved', SEND], ['changes_requested', REWRITE]] as const) {
      const ids = pageBody.parse(await getJson(`/api/jobs?draft=${state}&limit=50`)).data.items.map((item) => item.id);
      if (ids.length > 0) say(`${String(ids.length)} ${ids.length === 1 ? 'draft is' : 'drafts are'} ${state === 'approved' ? 'approved and not sent' : 'sent back'}: ${ids.join(', ')}. ${todo}`);
    }
  }
}

function handleBlock(block: string): void {
  const name = /^event: (.*)$/m.exec(block)?.[1];
  const data = /^data: (.*)$/m.exec(block)?.[1];
  if (!name || !data) return;
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return;
  }
  if (name === 'dictation.requested' && watchDictations) {
    const parsed = dictationEvent.safeParse(payload);
    say(`new dictation: ${parsed.success ? parsed.data.dictationId : 'unknown'}. ${TIDY}`);
  } else if (name === 'job.created' && watchJobs) {
    const parsed = jobEvent.safeParse(payload);
    noteJob(parsed.success ? parsed.data.source : null);
  } else if ((name === 'draft.approved' || name === 'draft.changes_requested') && watchJobs) {
    const parsed = draftEvent.safeParse(payload);
    const job = parsed.success ? `${parsed.data.jobId} (version ${String(parsed.data.draftVersion)})` : 'unknown job';
    say(name === 'draft.approved' ? `draft approved: ${job}. ${SEND}` : `draft sent back: ${job}. ${REWRITE}`);
  }
}

async function watch(): Promise<void> {
  const response = await fetch(`${base}/api/events`, { headers: { ...headers, Accept: 'text/event-stream' } });
  if (!response.ok || !response.body) throw new Error(`HTTP ${String(response.status)}`);
  const what = only === 'dictation' ? 'dictations' : only === 'jobs' ? 'new jobs' : 'dictations and new jobs';
  say(down ? `gateway back; watching for ${what}` : `watching for ${what}`);
  down = false;
  await announceWaiting();
  let buffer = '';
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    buffer += next.value.replaceAll('\r\n', '\n');
    let end = buffer.indexOf('\n\n');
    while (end !== -1) {
      handleBlock(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf('\n\n');
    }
  }
  throw new Error('stream closed');
}

for (;;) {
  try {
    await watch();
  } catch (error) {
    // Report jobs already counted before saying the stream dropped; the catch-up after reconnecting covers the rest.
    if (flushTimer) clearTimeout(flushTimer);
    flushJobs();
    // Every stdout line wakes the agent, so an outage is reported once, not on every retry.
    if (!down) {
      down = true;
      say(`gateway not reachable (${error instanceof Error ? error.message : 'error'}); retrying quietly every 5 s, nothing to do until it is back`);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}
