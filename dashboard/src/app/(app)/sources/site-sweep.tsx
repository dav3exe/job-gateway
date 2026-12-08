'use client';

import { NotepadText } from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TimeAgo } from '@/components/time-ago';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { SWEEP_HOURS, type Sweep, type SweepState } from '@/schemas/gateway.schema';
import { setSiteSweepHours, sweepSiteNow } from './actions';

const TICK_MS = 30_000;

/** Every state says in words what it means; red only where it needs the owner. */
const LABELS: Record<SweepState, { text: string; tone: 'quiet' | 'ink' | 'red' | 'muted' }> = {
  scheduled: { text: 'On schedule', tone: 'quiet' },
  due: { text: 'Due now, waiting for your agent', tone: 'ink' },
  overdue: { text: 'Overdue', tone: 'red' },
  never: { text: 'Never swept', tone: 'red' },
  needs_you: { text: 'Needs you', tone: 'red' },
  paused: { text: 'Paused, not being swept', tone: 'muted' },
};

/** "in 3 h 20 min" / "4 h 5 min" for a span in ms. */
function span(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${String(minutes)} min`;
  return rest === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(rest)} min`;
}

/**
 * A job site's sweep in three short lines, so a list of many sites stays scannable: the state with
 * its timing and the interval (editable), a bar that fills towards the next sweep, and the last sweep
 * with the agent's note on one line (all of it in a tooltip). Sweep now sits at the right of the
 * first line. Re-reads the clock every 30 s.
 */
export function SiteSweep({ id, name, sweep, lastCheckedAt, lastCheckNote }: { id: string; name: string; sweep: Sweep; lastCheckedAt: string | null; lastCheckNote: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);

  // The server worked the state out when the page loaded; a scheduled site can fall due while it is open.
  const dueAt = sweep.nextDueAt ? new Date(sweep.nextDueAt).getTime() : null;
  const state: SweepState = sweep.state === 'scheduled' && dueAt !== null && dueAt <= now ? 'due' : sweep.state;
  const label = LABELS[state];
  const periodMs = sweep.everyHours * 3_600_000;
  const progress = state === 'scheduled' && dueAt !== null ? Math.min(1, Math.max(0, 1 - (dueAt - now) / periodMs)) : state === 'paused' ? 0 : 1;

  const run = (action: () => Promise<{ ok: boolean; message: string }>) => {
    startTransition(async () => {
      setResult(await action());
    });
  };

  let timing: string | null = null;
  if (state === 'scheduled' && dueAt !== null) timing = `next in ${span(dueAt - now)}`;
  else if (state === 'overdue' && dueAt !== null) timing = `by ${span(now - dueAt)}`;
  else if (state === 'due') timing = 'agent woken';

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[0.8125rem]">
          <span className={cn('font-bold', label.tone === 'red' && 'text-red', label.tone === 'muted' && 'font-normal text-muted')}>{label.text}</span>
          {timing ? <span className="num text-muted">· {timing}</span> : null}
          {/* "every [6 h]" never splits across lines. */}
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-muted" id={`sweep-every-${id}`}>
            · every
          </span>
          <Select
            value={String(sweep.everyHours)}
            disabled={pending}
            onValueChange={(value) => {
              run(() => setSiteSweepHours(id, Number(value)));
            }}
          >
            <SelectTrigger aria-label={`Sweep ${name} every`} className="num h-7 min-h-7 w-auto gap-1 px-1.5 py-0 text-xs">
              {/* Children so the server sends the label too; without them it is blank until the page hydrates. */}
              <SelectValue>{sweep.everyHours} h</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SWEEP_HOURS.map((hours) => (
                <SelectItem key={hours} value={String(hours)}>
                  {hours} {hours === 1 ? 'hour' : 'hours'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          </span>
        </p>
        <Button
          type="button"
          size="sm"
          className="shrink-0 whitespace-nowrap"
          aria-label={`Sweep ${name} now`}
          disabled={pending || state === 'due'}
          onClick={() => {
            run(() => sweepSiteNow(id));
          }}
        >
          Sweep now
        </Button>
      </div>

      {/* Fills from the last sweep to the next; full and red once the site is waiting too long. */}
      <div
        role="progressbar"
        aria-label={`Time to the next sweep of ${name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="h-0.5 w-full bg-line-soft"
      >
        <div
          className={cn('h-full transition-[width] duration-500 ease-out motion-reduce:transition-none', label.tone === 'red' ? 'bg-red' : state === 'paused' ? 'bg-transparent' : 'bg-ink')}
          style={{ width: `${String(Math.round(progress * 100))}%` }}
        />
      </div>

      <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
        <span className="num shrink-0">
          {lastCheckedAt ? (
            <>
              Swept <TimeAgo iso={lastCheckedAt} />
            </>
          ) : (
            'No sweep yet'
          )}
        </span>
        {lastCheckNote ? (
          <Popover>
            {/* The agent's note can run long, so it opens on click instead of repeating cut-off text under every site. */}
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Read the agent's note for ${name}`}
                className={cn('-my-1 inline-flex size-6 shrink-0 items-center justify-center rounded-[2px] text-ink hover:bg-paper', state === 'needs_you' && 'text-red')}
              >
                <NotepadText aria-hidden className="size-4" strokeWidth={1.5} />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1rem)] p-0">
              <p className="border-b border-line px-3 py-2 text-xs font-bold">
                Agent&apos;s note
                {lastCheckedAt ? (
                  <span className="num font-normal text-muted">
                    {' · '}
                    <TimeAgo iso={lastCheckedAt} />
                  </span>
                ) : null}
              </p>
              <p className="max-h-64 overflow-y-auto px-3 py-2 text-[0.8125rem] leading-normal whitespace-pre-wrap">{lastCheckNote}</p>
            </PopoverContent>
          </Popover>
        ) : null}
      </p>
      {/* Always present so screen readers announce the result; hidden while empty. */}
      <p role="status" className={cn('text-xs empty:hidden', result && !result.ok ? 'text-red' : 'text-muted')}>
        {pending ? 'Saving…' : result?.message}
      </p>
    </div>
  );
}
