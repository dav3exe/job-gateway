'use client';

import { useState, useTransition } from 'react';
import { setJobStatus } from '@/app/(app)/actions';
import type { JobStatus, SettableStatus } from '@/schemas/gateway.schema';

const ACTIONS: { status: SettableStatus; label: string; primary?: boolean }[] = [
  { status: 'shortlisted', label: 'Shortlist', primary: true },
  { status: 'applied', label: 'Mark applied' },
  { status: 'skipped', label: 'Skip' },
];

/** One click records the decision; the current status shows as a pressed button and can be undone. */
export function JobActions({ jobId, status }: { jobId: string; status: JobStatus }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const choose = (next: SettableStatus) => {
    startTransition(async () => {
      setResult(await setJobStatus(jobId, next));
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5" aria-busy={pending}>
        {ACTIONS.map((action) => {
          const current = status === action.status;
          return (
            <button
              key={action.status}
              type="button"
              className={`btn ${action.primary && !current ? 'btn-primary' : ''}`}
              aria-pressed={current}
              disabled={pending}
              onClick={() => {
                choose(action.status);
              }}
            >
              {action.label}
            </button>
          );
        })}
        {status !== 'new' && status !== 'duplicate' ? (
          <button type="button" className="btn" disabled={pending} onClick={() => { choose('new'); }}>
            Back to new
          </button>
        ) : null}
      </div>
      <p role="status" className={`min-h-5 text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
        {pending ? 'Saving…' : result?.message}
      </p>
    </div>
  );
}
