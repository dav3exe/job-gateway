'use client';

import { useState, useTransition } from 'react';
import type { JobStatus, SettableStatus } from '@/schemas/gateway.schema';
import { Button } from '@/components/ui/button';
import { useJobActions } from '@/hooks/use-job-actions';

type Action = { status: SettableStatus; label: string; primary?: boolean };

const JOB_ACTIONS: Action[] = [
  { status: 'shortlisted', label: 'Shortlist', primary: true },
  { status: 'applied', label: 'Mark applied' },
  { status: 'skipped', label: 'Skip' },
];

/** A lead you reach out to: contacted once someone wrote to them, replied when they answer. */
const OPPORTUNITY_ACTIONS: Action[] = [
  { status: 'contacted', label: 'Mark contacted', primary: true },
  { status: 'replied', label: 'They replied' },
  { status: 'skipped', label: 'Not interested' },
];

interface JobActionsProps {
  jobId: string;
  status: JobStatus;
  kind: 'job' | 'opportunity';
  /** True when another control on the view is the primary action (a draft waiting for approval). */
  quiet?: boolean;
}

/** One click records the decision; the current status shows as a pressed button and can be undone. */
export function JobActions({ jobId, status, kind, quiet = false }: JobActionsProps) {
  const { setJobStatus } = useJobActions();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  /** Red marks the next step; once the job is applied to, skipped or answered, that step is behind it. */
  const decided = status !== 'new' && status !== 'shortlisted';
  const actions = kind === 'opportunity' ? OPPORTUNITY_ACTIONS : JOB_ACTIONS;

  const choose = (next: SettableStatus) => {
    startTransition(async () => {
      setResult(await setJobStatus(jobId, next));
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex flex-wrap gap-1.5" aria-busy={pending}>
        {actions.map((action) => {
          const current = status === action.status;
          return (
            <Button
              key={action.status}
              type="button"
              variant={action.primary && !current && !quiet && !decided ? 'primary' : 'default'}
              aria-pressed={current}
              disabled={pending}
              onClick={() => {
                choose(action.status);
              }}
            >
              {action.label}
            </Button>
          );
        })}
        {status !== 'new' && status !== 'duplicate' ? (
          <Button type="button" disabled={pending} onClick={() => { choose('new'); }}>
            Back to new
          </Button>
        ) : null}
      </div>
      {/* Beside the buttons, so it needs no line of its own kept free. */}
      <p role="status" className={`text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
        {pending ? 'Saving…' : result?.message}
      </p>
    </div>
  );
}
