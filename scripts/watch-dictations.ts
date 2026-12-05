/**
 * For an agent session (Claude Code): prints one line each time Tolu dictates instructions on the
 * dashboard, so the agent can tidy it with the MCP tools list_dictations and submit_dictation.
 * Run it under the Monitor tool: `npm.cmd run dictation:watch`. Each line is one dictation to do.
 * Uses the agent key from .env (API_KEY if there is none); never prints it or the dictated text.
 */
import { z } from 'zod';
import { loadEnv } from '../src/config/env.js';

const env = loadEnv();
const key = env.AGENT_API_KEY ?? env.API_KEY;
const base = `http://${env.HOST === '0.0.0.0' ? '127.0.0.1' : env.HOST}:${String(env.PORT)}`;
const headers = { Authorization: `Bearer ${key}` };
const RETRY_MS = 5000;

const waitingBody = z.object({ data: z.array(z.object({ id: z.string(), subject: z.string().nullable() })) });
const eventData = z.object({ dictationId: z.string() });

const say = (line: string) => {
  console.log(`[${new Date().toLocaleTimeString()}] ${line}`);
};

/** Dictations already waiting when the watcher starts (or reconnects). */
async function announceWaiting(): Promise<void> {
  const response = await fetch(`${base}/api/dictation`, { headers });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  const body = waitingBody.parse(await response.json());
  for (const item of body.data) say(`dictation waiting: ${item.id}${item.subject ? ` (${item.subject})` : ''}. Tidy it with list_dictations and submit_dictation.`);
}

async function watch(): Promise<void> {
  const response = await fetch(`${base}/api/events`, { headers: { ...headers, Accept: 'text/event-stream' } });
  if (!response.ok || !response.body) throw new Error(`HTTP ${String(response.status)}`);
  say('watching for dictations');
  await announceWaiting();
  let buffer = '';
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    buffer += next.value;
    let end = buffer.indexOf('\n\n');
    while (end !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (block.includes('event: dictation.requested')) {
        const data = /^data: (.*)$/m.exec(block)?.[1];
        const parsed = data ? eventData.safeParse(JSON.parse(data)) : null;
        const id = parsed?.success ? parsed.data.dictationId : undefined;
        say(`new dictation: ${id ?? 'unknown'}. Tidy it with list_dictations and submit_dictation.`);
      }
      end = buffer.indexOf('\n\n');
    }
  }
  throw new Error('stream closed');
}

for (;;) {
  try {
    await watch();
  } catch (error) {
    say(`gateway not reachable (${error instanceof Error ? error.message : 'error'}); retrying in 5 s`);
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
}
