'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useJobActions } from '@/hooks/use-job-actions';
import type { ActionResult } from '@/lib/action-result';
import { answerHint, dateValue, momentOf, outcomesFor, shortDay } from '@/lib/job-history';
import { OUTCOME_DATE_WORDS, OUTCOME_LABELS } from '@/lib/job-outcomes';
import type { Job, JobOutcome } from '@/schemas/gateway.schema';

/**
 * How an application went, in one click. Once answered it is one line, and Change answer opens the choices again with
 * the day the owner heard and a way to remove it. It does not change the job's status: a job with an interview is
 * still applied.
 */
export function JobOutcomePanel({ job }: { job: Job }) {
  const { setJobOutcome, setJobStatus } = useJobActions();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const headingId = useId();
  /** The choices are open on an answered job: just picked, or opened with Change answer. */
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLElement>(null);
  /** The button that was pressed goes away when the choices open or close, so the focus moves to what took its place. */
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    box.current?.querySelector<HTMLElement>(editing ? '[aria-pressed="true"]' : '[data-change-answer]')?.focus();
  }, [editing]);
  const open = (next: boolean) => {
    moveFocus.current = true;
    setEditing(next);
  };

  const save = (outcome: JobOutcome | null, at?: string) => {
    startTransition(async () => {
      const saved = await setJobOutcome(job.id, outcome, at);
      setResult(saved);
      if (saved.ok) setEditing(outcome !== null);
    });
  };

  if (job.outcome && !editing) {
    return (
      <section ref={box} aria-label="How this application went" className="flex flex-wrap items-center gap-x-3.5 border-t border-line-soft pt-3">
        <p className="text-[0.8125rem]">
          <span className="font-bold">{OUTCOME_LABELS[job.outcome]}</span>
          {job.outcomeAt ? <span className="text-muted"> · {OUTCOME_DATE_WORDS[job.outcome]}{shortDay(job.outcomeAt)}</span> : null}
        </p>
        <Button type="button" variant="text" size="text" className="min-h-8" data-change-answer onClick={() => { open(true); }}>
          Change answer
        </Button>
      </section>
    );
  }

  return (
    <section ref={box} aria-labelledby={headingId} className="flex flex-col gap-2.5 border-t border-line-soft pt-4">
      <div>
        <h4 id={headingId} className="text-[0.8125rem] font-bold">{job.kind === 'opportunity' ? 'Have you heard back from them?' : 'Have you heard back about this application?'}</h4>
        <p className="mt-0.5 text-xs text-muted">{answerHint(job)}</p>
      </div>
      {/* Two even columns of taller buttons on a phone, one row from 640 px. */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-1.5" aria-busy={pending}>
        {/* A lead's reply is its status, but it answers this question too, so it stands with the other answers. */}
        {job.kind === 'opportunity' ? (
          <Button
            type="button"
            className="max-sm:min-h-11"
            aria-pressed={job.status === 'replied' && !job.outcome}
            disabled={pending}
            onClick={() => {
              if (job.status === 'replied') return;
              startTransition(async () => {
                setResult(await setJobStatus(job.id, 'replied'));
              });
            }}
          >
            {OUTCOME_LABELS.replied}
          </Button>
        ) : null}
        {outcomesFor(job.kind).map((outcome) => (
          <Button
            key={outcome}
            type="button"
            className="max-sm:min-h-11"
            aria-pressed={job.outcome === outcome}
            disabled={pending}
            onClick={() => {
              if (job.outcome !== outcome) save(outcome);
            }}
          >
            {OUTCOME_LABELS[outcome]}
          </Button>
        ))}
      </div>
      {job.outcome && job.outcomeAt ? (
        // Keyed on the saved answer, so a new one starts from its own date.
        <HeardOn key={`${job.outcome}-${job.outcomeAt}`} outcome={job.outcome} at={job.outcomeAt} pending={pending} onSave={save} onDone={() => { open(false); }} />
      ) : null}
      {/* Always in the page, so a screen reader hears it, but it takes no room until there is something to say. */}
      <p role="status" className={`text-xs empty:-mt-2.5 ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
        {pending ? 'Saving…' : result?.message}
      </p>
    </section>
  );
}

interface HeardOnProps {
  outcome: JobOutcome;
  at: string;
  pending: boolean;
  onSave: (outcome: JobOutcome | null, at?: string) => void;
  onDone: () => void;
}

/** The day the owner heard. A changed date is saved with its own button, since typing one passes through wrong dates. */
function HeardOn({ outcome, at, pending, onSave, onDone }: HeardOnProps) {
  const id = useId();
  const saved = dateValue(new Date(at));
  const [value, setValue] = useState(saved);
  const changed = value !== saved;
  const moment = momentOf(value);
  const wrong = changed && moment === null;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Label htmlFor={id} className="text-xs font-normal text-muted">When did they tell you?</Label>
        <Input
          id={id}
          type="date"
          className="num w-auto"
          max={dateValue(new Date())}
          value={value}
          disabled={pending}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? `${id}-error` : undefined}
          onChange={(event) => {
            setValue(event.target.value);
          }}
        />
        {changed ? (
          <Button
            type="button"
            disabled={pending || moment === null}
            onClick={() => {
              if (moment) onSave(outcome, moment);
            }}
          >
            Save date
          </Button>
        ) : null}
        <Button
          type="button"
          variant="text"
          size="text"
          className="min-h-9"
          disabled={pending}
          onClick={() => {
            onSave(null);
          }}
        >
          Remove this answer
        </Button>
        <Button type="button" variant="text" size="text" className="min-h-9" disabled={pending} onClick={onDone}>
          Done
        </Button>
      </div>
      {wrong ? (
        <p id={`${id}-error`} className="text-xs text-red">Choose today or an earlier date.</p>
      ) : null}
    </div>
  );
}
