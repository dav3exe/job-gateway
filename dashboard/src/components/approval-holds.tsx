'use client';

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/action-result';
import type { Hold, HoldMap } from '@/lib/held-drafts';

/** How long Approve can be undone. Nothing is told to the gateway, so to your agent, until it passes. */
export const HOLD_SECONDS = 10;

interface Holds {
  holds: HoldMap;
  start: (jobId: string, hold: Pick<Hold, 'version' | 'edits' | 'keep'>, approve: () => Promise<ActionResult>) => void;
  undo: (jobId: string) => void;
  /** Ends a countdown without approving, saying why where the draft is shown. */
  cancel: (jobId: string, message: string) => void;
  /** Forgets finished approvals that have a kept row (leaving the Agent page). */
  clearApproved: () => void;
}

const HoldsContext = createContext<Holds | null>(null);

export function useApprovalHolds(): Holds {
  const holds = use(HoldsContext);
  if (!holds) throw new Error('ApprovalHoldsProvider is missing.');
  return holds;
}

/**
 * Approvals waiting out their undo time. It sits above the pages, so the countdown goes on while you look at
 * something else. Closing the tab drops it: the draft then stays waiting, and nothing is sent.
 */
export function ApprovalHoldsProvider({ children }: { children: ReactNode }) {
  const [holds, setHolds] = useState<Record<string, Hold>>({});
  const timers = useRef(new Map<string, number>());

  const change = useCallback((jobId: string, next: Partial<Hold>) => {
    setHolds((all) => (all[jobId] ? { ...all, [jobId]: { ...all[jobId], ...next } } : all));
  }, []);

  const stop = useCallback((jobId: string) => {
    window.clearTimeout(timers.current.get(jobId));
    timers.current.delete(jobId);
  }, []);

  const start = useCallback<Holds['start']>(
    (jobId, hold, approve) => {
      stop(jobId);
      setHolds((all) => ({ ...all, [jobId]: { ...hold, state: 'holding', until: Date.now() + HOLD_SECONDS * 1000 } }));
      timers.current.set(
        jobId,
        window.setTimeout(() => {
          timers.current.delete(jobId);
          change(jobId, { state: 'sending' });
          void approve().then((outcome) => {
            change(jobId, outcome.ok ? { state: 'approved' } : { state: 'failed', message: outcome.message });
          });
        }, HOLD_SECONDS * 1000),
      );
    },
    [change, stop],
  );

  const undo = useCallback<Holds['undo']>(
    (jobId) => {
      // No timer means the approval has already gone.
      if (!timers.current.has(jobId)) return;
      stop(jobId);
      setHolds((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== jobId)));
    },
    [stop],
  );

  const cancel = useCallback<Holds['cancel']>(
    (jobId, message) => {
      stop(jobId);
      change(jobId, { state: 'failed', message });
    },
    [change, stop],
  );

  const clearApproved = useCallback(() => {
    setHolds((all) => Object.fromEntries(Object.entries(all).filter(([, hold]) => !(hold.keep && hold.state === 'approved'))));
  }, []);

  // Signing out leaves this provider: what had not been approved yet never is.
  useEffect(() => {
    const running = timers.current;
    return () => {
      running.forEach((timer) => { window.clearTimeout(timer); });
      running.clear();
    };
  }, []);

  const holding = Object.values(holds).some((hold) => hold.state === 'holding');
  useEffect(() => {
    if (!holding) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); };
  }, [holding]);

  const value = useMemo(() => ({ holds, start, undo, cancel, clearApproved }), [holds, start, undo, cancel, clearApproved]);
  return <HoldsContext value={value}>{children}</HoldsContext>;
}
