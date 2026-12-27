'use client';

import { useEffect, useState } from 'react';
import { HOLD_SECONDS } from '@/components/approval-holds';
import { Button } from '@/components/ui/button';
import type { Hold } from '@/lib/held-drafts';

interface ApprovalStatusProps {
  hold: Hold;
  to: string | null;
  onUndo: () => void;
  /** Opens the next waiting draft (Agent page); without one, no button. */
  onNext?: (() => void) | undefined;
}

/** What happened to your Approve, where the buttons were: the countdown with Undo, then Approved. */
export function ApprovalStatus({ hold, to, onUndo, onNext }: ApprovalStatusProps) {
  return (
    <div className="flex flex-col items-start gap-2 border border-ink px-3.5 py-3 text-[0.8125rem]">
      {hold.state === 'holding' ? (
        <>
          <Countdown until={hold.until} />
          <Button type="button" onClick={onUndo}>
            Undo, do not approve
          </Button>
        </>
      ) : (
        <div role="status">
          <p className="text-sm font-bold">{hold.state === 'sending' ? 'Approving…' : 'Approved'}</p>
          {hold.state === 'approved' ? <p>Your agent will send this message{to ? <> to <span className="[overflow-wrap:anywhere]">{to}</span></> : null}.</p> : null}
        </div>
      )}
      {hold.state === 'approved' && onNext ? (
        <Button type="button" onClick={onNext}>
          Open the next draft
        </Button>
      ) : null}
    </div>
  );
}

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => { setNow(Date.now()); }, 250);
    return () => { window.clearInterval(timer); };
  }, []);
  const left = Math.max(0, until - now);
  const seconds = Math.ceil(left / 1000);
  return (
    <div className="flex flex-col gap-1 self-stretch">
      {/* Said once to a screen reader, not every second. */}
      <p role="status" className="sr-only">Approving in {HOLD_SECONDS} seconds. You can undo it until then.</p>
      <p aria-hidden className="text-sm font-bold">
        Approving this message in <span className="num">{seconds}</span> {seconds === 1 ? 'second' : 'seconds'}
      </p>
      <p>Your agent cannot see the approval yet. Keep this tab open until the countdown ends.</p>
      <div aria-hidden className="mt-1 h-[3px] bg-line">
        <div className="h-full bg-ink" style={{ width: `${String((left / (HOLD_SECONDS * 1000)) * 100)}%` }} />
      </div>
    </div>
  );
}
