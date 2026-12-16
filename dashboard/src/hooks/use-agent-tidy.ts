'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';

/** How often to ask whether the agent has answered. */
const POLL_MS = 2000;
/** Stop waiting after this long; the raw text stays in the box. */
const WAIT_MS = 3 * 60_000;

/** waiting: sent to the agent, no answer yet. */
export type AgentTidyStatus = 'idle' | 'waiting';

/** How a wait ended: the agent answered, it was cancelled (Stop waiting, closing the box), or no answer came. */
export type AgentTidyOutcome = 'tidied' | 'cancelled' | 'failed';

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

    let dictationId: string;
    try {
      dictationId = (await browserGateway.queueDictation({ text, subject })).id;
    } catch (error) {
      finish(`${error instanceof GatewayError ? error.message : 'Could not reach the gateway.'} Your own words are still in the box.`);
      return run.current === mine ? 'failed' : 'cancelled';
    }

    const deadline = Date.now() + WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      if (run.current !== mine) return 'cancelled';
      const current = await browserGateway.dictation(dictationId).catch((error: unknown) => (error instanceof GatewayError && error.status === 404 ? 'gone' : null));
      if (run.current !== mine) return 'cancelled';
      if (current === 'gone') {
        finish('The gateway restarted before your agent answered. Your own words are still in the box.');
        return 'failed';
      }
      if (current?.status === 'done' && current.tidiedText) {
        onTidied(current.tidiedText);
        finish(null);
        return 'tidied';
      }
    }
    finish('Your agent did not answer in 3 minutes. Is its session running the watcher (npm run agent:wait)?');
    return run.current === mine ? 'failed' : 'cancelled';
  }, []);

  // Stop waiting when the box goes away.
  useEffect(() => cancel, [cancel]);

  return { status, note, tidy, cancel };
}
