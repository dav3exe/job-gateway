'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** How often to ask whether the agent has answered. */
const POLL_MS = 2000;
/** Stop waiting after this long; the raw text stays in the box. */
const WAIT_MS = 3 * 60_000;

/** waiting: sent to the agent, no answer yet. */
export type AgentTidyStatus = 'idle' | 'waiting';

/** How a wait ended: the agent answered, it was cancelled (Stop waiting, closing the box), or no answer came. */
export type AgentTidyOutcome = 'tidied' | 'cancelled' | 'failed';

function messageOf(body: unknown): string | null {
  return typeof body === 'object' && body !== null && 'message' in body && typeof body.message === 'string' ? body.message : null;
}

function dictationOf(body: unknown): { id: string; status: string; tidiedText: string | null } | null {
  const data = typeof body === 'object' && body !== null && 'data' in body ? body.data : null;
  if (typeof data !== 'object' || data === null) return null;
  const id = 'id' in data && typeof data.id === 'string' ? data.id : null;
  const status = 'status' in data && typeof data.status === 'string' ? data.status : null;
  const tidiedText = 'tidiedText' in data && typeof data.tidiedText === 'string' ? data.tidiedText : null;
  return id && status ? { id, status, tidiedText } : null;
}

/**
 * Sends the whole instructions text to the owner's AI agent (through the gateway) and waits for its tidied version:
 * misheard words fixed, punctuation added. No API key: the agent session connected to the gateway does
 * the work. `onTidied` gets the agent's text; if the agent does not answer, `note` says so.
 */
export function useAgentTidy() {
  const [status, setStatus] = useState<AgentTidyStatus>('idle');
  const [note, setNote] = useState<string | null>(null);
  /** Bumped to abandon every wait (Cancel, closing the box). Several dictations can wait at once. */
  const run = useRef(0);
  const waiting = useRef(0);

  const cancel = useCallback(() => {
    run.current += 1;
    waiting.current = 0;
    setNote(null);
    setStatus('idle');
  }, []);

  const tidy = useCallback(async (text: string, subject: string, onTidied: (tidied: string) => void): Promise<AgentTidyOutcome> => {
    const mine = run.current;
    waiting.current += 1;
    setNote(null);
    setStatus('waiting');
    const finish = (message: string | null) => {
      if (run.current !== mine) return;
      waiting.current -= 1;
      if (message) setNote(message);
      if (waiting.current === 0) setStatus('idle');
    };

    const created = await fetch('/api/dictation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, subject }),
    }).catch(() => null);
    const createdBody: unknown = await created?.json().catch(() => null);
    const dictation = dictationOf(createdBody);
    if (!created?.ok || !dictation) {
      finish(`${messageOf(createdBody) ?? 'Could not reach the gateway.'} Your own words are still in the box.`);
      return run.current === mine ? 'failed' : 'cancelled';
    }

    const deadline = Date.now() + WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      if (run.current !== mine) return 'cancelled';
      const response = await fetch(`/api/dictation/${dictation.id}`, { cache: 'no-store' }).catch(() => null);
      if (run.current !== mine) return 'cancelled';
      const current = dictationOf(await response?.json().catch(() => null));
      if (response?.status === 404) {
        finish('The gateway restarted before your agent answered. Your own words are still in the box.');
        return 'failed';
      }
      if (current?.status === 'done' && current.tidiedText) {
        onTidied(current.tidiedText);
        finish(null);
        return 'tidied';
      }
    }
    finish('Your agent did not answer in 3 minutes. Is its session running the watcher (npm run agent:watch)?');
    return run.current === mine ? 'failed' : 'cancelled';
  }, []);

  // Stop waiting when the box goes away.
  useEffect(() => cancel, [cancel]);

  return { status, note, tidy, cancel };
}
