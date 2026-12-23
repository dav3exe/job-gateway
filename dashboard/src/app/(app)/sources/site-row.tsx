'use client';

import { Bot, ChevronLeft, Ellipsis, FileText, Pause, Trash } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { useDataSource } from '@/components/data-source';
import { SourcePicture } from '@/components/source-picture';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { safeHref } from '@/lib/job-view';
import { instructionsHref } from '@/lib/agent-pages';
import { cn } from '@/lib/utils';
import { SWEEP_HOURS, type JobSite, type Sweep, type SweepState } from '@/schemas/gateway.schema';
import { HOSTED_SWEEP_HOURS } from '@/schemas/website-store.schema';
import { useSourceActions } from './use-source-actions';
import { instructionsSummary } from './instructions-link';

const TICK_MS = 30_000;

/** The row's action: underlined words on a phone, a small button from 56 rem of list width. */
const GO = '@max-4xl:-my-1 @max-4xl:min-h-9 @max-4xl:border-0 @max-4xl:bg-transparent @max-4xl:px-0 @max-4xl:text-[0.8125rem] @max-4xl:underline';

type Tone = 'ink' | 'red' | 'muted';
type Result = { ok: boolean; message: string };

/** Every state is a word, and red only where it needs the owner; its detail follows in muted text. */
const STATES: Record<SweepState, { word: string; tone: Tone }> = {
  scheduled: { word: 'On schedule', tone: 'ink' },
  due: { word: 'Due now', tone: 'ink' },
  overdue: { word: 'Late', tone: 'red' },
  never: { word: 'Not searched yet', tone: 'red' },
  needs_you: { word: 'Needs you', tone: 'red' },
  paused: { word: 'Paused', tone: 'muted' },
};

/** The More menu shows its list, the Remove… question, or the choice of who reads the site. */
type MenuView = 'list' | 'remove' | 'reader';

/** The two answers to "Who reads it" (W1-4), as the owner sees them. */
const READERS = {
  gateway: {
    title: 'Job Gateway helps',
    text: 'Where the site allows it, Job Gateway reads new listings itself and calls your agent only for those. This uses less of your AI plan.',
  },
  agent: {
    title: 'Your agent only',
    text: 'Your agent searches the site in its own browser every time. This uses more of your AI plan.',
  },
} as const;

/** "Reported 2 jobs, passed over 9 listings." from the agent's last check, when it said. */
function checkCounts(site: JobSite): string | null {
  if (site.sweptBy !== 'agent' || site.lastReportedCount === null) return null;
  const jobs = `Reported ${String(site.lastReportedCount)} ${site.lastReportedCount === 1 ? 'job' : 'jobs'}`;
  if (site.lastPassedOverCount === null) return `${jobs}.`;
  return `${jobs}, passed over ${String(site.lastPassedOverCount)} ${site.lastPassedOverCount === 1 ? 'listing' : 'listings'}.`;
}

/** "26 h" for a span of an hour or more (minutes dropped), "40 min" under an hour. */
function shortSpan(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? `${String(minutes)} min` : `${String(Math.floor(minutes / 60))} h`;
}

/**
 * The clock, re-read every 30 s, so a scheduled site falls due and its timing moves while the page is open.
 * The server's clock drew the first paint; it is read again right after the page loads, so the
 * timing matches this computer's clock at once (the attributes that depend on it allow the difference).
 */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

/** The server worked the state out when the page loaded; a scheduled site can fall due since. */
function liveSweep(sweep: Sweep, now: number): { state: SweepState; word: string; progress: number } {
  const dueAt = sweep.nextDueAt ? new Date(sweep.nextDueAt).getTime() : null;
  const state: SweepState = sweep.state === 'scheduled' && dueAt !== null && dueAt <= now ? 'due' : sweep.state;

  const passed = dueAt === null ? 0 : 1 - (dueAt - now) / (sweep.everyHours * 3_600_000);
  // Empty before the first search and while paused; full once it is due.
  const progress = state === 'scheduled' ? Math.min(1, Math.max(0, passed)) : state === 'paused' || state === 'never' ? 0 : 1;

  let word = STATES[state].word;
  if (state === 'scheduled' && dueAt !== null) word = `Next in ${shortSpan(dueAt - now)}`;
  else if (state === 'overdue' && dueAt !== null) word = `Late by ${shortSpan(now - dueAt)}`;
  return { state, word, progress };
}

/**
 * A job site (Tolu, 23 Dec 2026): its name, when it is searched next over a bar that fills, what was last found there,
 * and one thing to do. Each line is there only when it has something to say, so no row has a hole in it. Stacked on a
 * phone, one line from 56 rem of list width (.site-row in globals.css). `alert`: a line of its own at the end.
 */
export function SiteRow({ site, alert }: { site: JobSite; alert: ReactNode }) {
  const now = useNow();
  const source = useDataSource();
  const hosted = source === 'hosted';
  const { removeJobSite, setJobSiteEnabled, setSiteGatewayHelp, setSiteSweepHours, sweepSiteNow } = useSourceActions();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<Result | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [view, setView] = useState<MenuView>('list');
  /** Keep (or Back) closes the question and puts the keyboard back on the item it came from, in the menu still open. */
  const removeItem = useRef<HTMLButtonElement>(null);
  const readerItem = useRef<HTMLButtonElement>(null);
  const backTo = useRef<'remove' | 'reader' | null>(null);
  useEffect(() => {
    if (view !== 'list' || !backTo.current) return;
    (backTo.current === 'remove' ? removeItem : readerItem).current?.focus();
    backTo.current = null;
  }, [view]);
  // The choice exists only on a gateway this browser reads, and one new enough to have it.
  const canChooseReader = source === 'gateway' && site.gatewayHelp !== null;

  const { state, word, progress } = liveSweep(site.sweep, now);
  const tone = STATES[state].tone;
  const href = safeHref(site.url);
  const summary = instructionsSummary(site.instructions, site.sendPolicy);

  const run = (action: () => Promise<Result>) => {
    setMenuOpen(false);
    setView('list');
    startTransition(async () => {
      setResult(await action());
    });
  };

  const searchAgain = () => {
    run(() => sweepSiteNow(site.id));
  };

  return (
    <li id={`site-${site.id}`} className={cn('site-row scroll-mt-20', site.enabled ? '' : 'text-muted')} aria-busy={pending}>
      <div className="site-name flex min-w-0 items-center gap-3">
        {/* The logo opens the site, like its address. */}
        {href ? (
          <a href={href} target="_blank" rel="noreferrer noopener" aria-label={`Open ${site.name} in a new tab`} className="shrink-0">
            <SourcePicture platform="web" site={site} className="size-8" />
          </a>
        ) : (
          <SourcePicture platform="web" site={site} className="size-8" />
        )}
        <div className="min-w-0 flex-1">
          {/* The whole name in a hint, for when the line cuts it off. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <h3 className="truncate text-sm font-bold">{site.name}</h3>
            </TooltipTrigger>
            <TooltipContent>{site.name}</TooltipContent>
          </Tooltip>
          {/* Relative, so the screen-reader-only words (absolute) are clipped with the line instead of widening the page. */}
          <p className="relative truncate text-xs text-muted">
            {href ? (
              <a href={href} target="_blank" rel="noreferrer noopener" className="underline">
                {site.url.replace(/^https?:\/\/(www\.)?/, '')}
              </a>
            ) : null}
            <span className="num">
              {href ? ' · ' : ''}
              {site.jobCount === 0 ? 'no jobs yet' : `${String(site.jobCount)} ${site.jobCount === 1 ? 'job' : 'jobs'}`}
            </span>
            {site.searchFor ? (
              <span className="@max-4xl:sr-only">
                {' · '}
                <span className="sr-only">Looking for: </span>
                {site.searchFor}
              </span>
            ) : null}
          </p>
        </div>
      </div>

      <div className="site-menu">
        <Popover
          open={menuOpen}
          onOpenChange={(open) => {
            setMenuOpen(open);
            if (!open) setView('list');
          }}
        >
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="-my-1" aria-label={`More for ${site.name}`}>
              <Ellipsis aria-hidden className="size-4" strokeWidth={1.5} />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className={cn('max-w-[calc(100vw-1rem)] p-1', view === 'reader' ? 'w-80' : 'w-64')}>
            {view === 'reader' ? (
              // Like Remove…, the menu turns into the choice; Back returns to the list.
              <div>
                <p className="flex items-center gap-1 pr-2 text-[0.8125rem] font-bold">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Back to the menu"
                    onClick={() => {
                      backTo.current = 'reader';
                      setView('list');
                    }}
                  >
                    <ChevronLeft aria-hidden className="size-4" strokeWidth={1.5} />
                  </Button>
                  <span id={`reader-${site.id}`} className="min-w-0 [overflow-wrap:anywhere]">
                    Who reads {site.name}
                  </span>
                </p>
                <RadioGroup
                  aria-labelledby={`reader-${site.id}`}
                  value={site.gatewayHelp === false ? 'agent' : 'gateway'}
                  disabled={pending}
                  onValueChange={(value) => {
                    const gatewayHelp = value === 'gateway';
                    if (gatewayHelp !== site.gatewayHelp) run(() => setSiteGatewayHelp(site.id, gatewayHelp));
                  }}
                  className="mt-1 flex flex-col gap-0.5"
                >
                  {(['gateway', 'agent'] as const).map((key) => {
                    const id = `reader-${site.id}-${key}`;
                    return (
                      <label
                        key={key}
                        htmlFor={id}
                        className="flex cursor-pointer gap-2.5 rounded-xs p-2 text-[0.8125rem] leading-normal transition-colors duration-200 ease-out hover:bg-paper has-[[data-state=checked]]:bg-paper has-[[data-state=checked]]:shadow-[inset_0_0_0_1px_var(--color-ink)]"
                      >
                        <RadioGroupItem id={id} value={key} className="mt-0.5" autoFocus={(key === 'agent') === (site.gatewayHelp === false)} />
                        <span className="min-w-0">
                          <span className="block font-bold">{READERS[key].title}</span>
                          <span className="block text-muted">{READERS[key].text}</span>
                        </span>
                      </label>
                    );
                  })}
                </RadioGroup>
                <p className="mt-1 border-t border-line-soft px-2 pt-2 pb-1 text-xs text-muted">Saved as soon as you choose, and used from the next search.</p>
              </div>
            ) : view === 'remove' ? (
              // Remove keeps its second click: the menu turns into the question, with Remove focused.
              <div className="p-2">
                <p className="text-[0.8125rem]">
                  Remove <span className="font-bold [overflow-wrap:anywhere]">{site.name}</span>? Jobs found there are kept.
                </p>
                <div className="mt-2 flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    autoFocus
                    disabled={pending}
                    onClick={() => {
                      run(() => removeJobSite(site.id));
                    }}
                  >
                    Remove
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      backTo.current = 'remove';
                      setView('list');
                    }}
                  >
                    Keep
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {canChooseReader ? (
                  <Button
                    ref={readerItem}
                    type="button"
                    variant="menu"
                    size="menu"
                    disabled={pending}
                    onClick={() => {
                      setView('reader');
                      setResult(null);
                    }}
                  >
                    <Bot aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                    <span className="min-w-0">
                      Who reads it
                      <span className="block text-xs text-muted">{site.gatewayHelp === false ? READERS.agent.title : READERS.gateway.title}</span>
                    </span>
                  </Button>
                ) : null}
                <Button asChild variant="menu" size="menu">
                  <Link href={instructionsHref(`site:${site.id}`)}>
                    <FileText aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                    <span className="min-w-0">
                      Instructions for your agent
                      <span className="block text-xs text-muted">{summary ?? 'None of its own yet'}</span>
                    </span>
                  </Link>
                </Button>
                {site.enabled ? (
                  <Button
                    type="button"
                    variant="menu"
                    size="menu"
                    disabled={pending}
                    onClick={() => {
                      run(() => setJobSiteEnabled(site.id, false));
                    }}
                  >
                    <Pause aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                    Stop watching
                  </Button>
                ) : null}
                <Button
                  ref={removeItem}
                  type="button"
                  variant="menu"
                  size="menu"
                  disabled={pending}
                  onClick={() => {
                    setView('remove');
                    setResult(null);
                  }}
                >
                  <Trash aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                  Remove…
                </Button>
              </>
            )}
          </PopoverContent>
        </Popover>
      </div>

      {/* When it is searched next, and how often. */}
      <div className="site-state flex min-w-0 items-center gap-1.5">
        <span className={cn('num shrink-0 text-sm font-medium whitespace-nowrap', tone === 'red' && 'text-red-deep', tone === 'muted' && 'font-normal text-muted')} suppressHydrationWarning>
          {word}
        </span>
        {site.enabled ? (
          <>
            <span aria-hidden className="text-muted">·</span>
            <Select
              value={String(site.sweep.everyHours)}
              disabled={pending}
              onValueChange={(value) => {
                run(() => setSiteSweepHours(site.id, Number(value)));
              }}
            >
              <SelectTrigger aria-label={`Search ${site.name} every`} className="num -my-1 h-9 min-h-9 w-auto gap-1 border-0 bg-transparent px-0 py-0 text-xs whitespace-nowrap text-muted hover:text-ink">
                {/* Children so the server sends the label too; without them it is blank until the page hydrates. */}
                <SelectValue>
                  <span className="@max-[22rem]:sr-only">every </span>
                  {site.sweep.everyHours} h
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {/* Without a gateway the agent runs once or twice a day: shorter intervals show, but need the app. */}
                {SWEEP_HOURS.filter((hours) => !hosted || hours <= 24).map((hours) => {
                  const needsApp = hosted && !HOSTED_SWEEP_HOURS.includes(hours);
                  return (
                    <SelectItem key={hours} value={String(hours)} disabled={needsApp}>
                      {hours} {hours === 1 ? 'hour' : 'hours'}
                      {needsApp ? ' (needs the app)' : ''}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </>
        ) : null}
      </div>
      {site.enabled ? (
        <span
          role="progressbar"
          aria-label={`Time to the next search of ${site.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          className="site-bar time-bar"
          suppressHydrationWarning
        >
          <span className={tone === 'red' ? 'bg-red' : 'bg-ink'} style={{ transform: `scaleX(${progress.toFixed(3)})` }} suppressHydrationWarning />
        </span>
      ) : null}

      {/* The one thing to do: plain words on a phone, a button where there is room. */}
      <div className={cn('site-go', state === 'needs_you' && '@max-4xl:hidden')}>
        {state === 'needs_you' ? (
          href ? (
            <Button asChild size="sm">
              <a href={href} target="_blank" rel="noreferrer noopener">
                Open the website
              </a>
            </Button>
          ) : null
        ) : !site.enabled ? (
          <Button type="button" size="sm" className={GO} aria-label={`Watch ${site.name} again`} disabled={pending} onClick={() => { run(() => setJobSiteEnabled(site.id, true)); }}>
            Watch again
          </Button>
        ) : state === 'due' ? (
          <span className="text-xs text-muted @max-[22rem]:sr-only">Waiting for your agent</span>
        ) : (
          <Button type="button" size="sm" className={GO} aria-label={hosted ? `Search ${site.name} in the next run` : `Search ${site.name} now`} disabled={pending} onClick={searchAgain}>
            {hosted ? 'Search next' : 'Search now'}
          </Button>
        )}
      </div>

      {state === 'needs_you' ? (
        <div className="site-note text-[0.8125rem]">
          <p className="[overflow-wrap:anywhere]">{site.lastCheckNote ?? 'Your agent could not search this site.'} Sign in there, then search again.</p>
          <div className="mt-3 flex flex-wrap gap-2 @4xl:mt-0.5">
            {href ? (
              <Button asChild className="@4xl:hidden">
                <a href={href} target="_blank" rel="noreferrer noopener">
                  Open the website
                </a>
              </Button>
            ) : null}
            <Button type="button" className="@4xl:min-h-6 @4xl:border-0 @4xl:bg-transparent @4xl:p-0 @4xl:underline" disabled={pending} onClick={searchAgain}>
              Search again
            </Button>
          </div>
        </div>
      ) : (
        <LastFound key={site.lastCheckedAt ?? 'never'} site={site} />
      )}

      <div className="site-more flex flex-col gap-1 empty:hidden">
        {alert}
        {/* Always present so screen readers announce each action's result; hidden while empty. */}
        <p role="status" className={cn('text-xs empty:hidden', result && !result.ok ? 'text-red' : 'text-muted')}>
          {pending ? 'Saving…' : result?.message}
        </p>
      </div>
    </li>
  );
}

/** What was last found on the site, on one line; pressing it shows the rest. A site never searched has no such line on a phone. */
function LastFound({ site }: { site: JobSite }) {
  const [open, setOpen] = useState(false);
  const counts = checkCounts(site);
  if (site.lastCheckedAt === null) return <p className="site-note text-xs text-muted @max-4xl:hidden">Nothing found yet</p>;
  const when = <TimeAgo iso={site.lastCheckedAt} />;
  if (!site.lastCheckNote) {
    return (
      <p className="site-note text-xs text-muted">
        Searched {when}
      </p>
    );
  }
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${site.sweptBy === 'gateway' ? 'What Job Gateway found' : 'What your agent said'} on ${site.name}: ${site.lastCheckNote}`}
      className="site-note block w-full cursor-pointer text-left text-xs leading-normal text-muted transition-colors duration-150 ease-out hover:text-ink"
      onClick={() => {
        setOpen(!open);
      }}
    >
      <span className={cn('block first-letter:uppercase', open ? '[overflow-wrap:anywhere] whitespace-pre-wrap' : 'truncate')}>
        <span className="num @4xl:hidden">{when}: </span>
        {site.lastCheckNote}
      </span>
      {open && counts ? <span className="num block">{counts}</span> : null}
      <span className="num hidden text-xs @4xl:block">{when}</span>
    </button>
  );
}
