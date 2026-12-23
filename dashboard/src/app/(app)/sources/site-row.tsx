'use client';

import { Bot, ChevronLeft, Ellipsis, FileText, NotepadText, Pause, Trash } from 'lucide-react';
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

/**
 * Below 56 rem of list width each row wraps into two lines that size themselves: the site fills the first
 * line beside its buttons (142 px: Search now, a 6 px gap, More), then the status takes what is left of the
 * second line beside the interval and the note icon, which sits in a 32 px box under More. The table itself
 * (SITE_TABLE) lives in page.tsx. The buttons come last in the markup (the laptop's column order), so on
 * phones the site and the buttons take order -1 to share the first line.
 */
const ROW = 'border-b border-line-soft @max-4xl:flex @max-4xl:flex-wrap @max-4xl:items-center @max-4xl:gap-x-3 @max-4xl:gap-y-2 @max-4xl:px-5 @max-4xl:py-3';
const CELL = 'px-2 py-2 align-middle @max-4xl:block @max-4xl:p-0';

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

/** Under the name, only when the owner chose something other than the usual. */
function ReaderLine({ site }: { site: JobSite }) {
  if (site.gatewayHelp !== false) return null;
  return <p className="mt-0.5 text-xs text-muted">Searched by your agent only</p>;
}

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
function liveSweep(sweep: Sweep, now: number): { state: SweepState; word: string; detail: string | null; progress: number } {
  const dueAt = sweep.nextDueAt ? new Date(sweep.nextDueAt).getTime() : null;
  const state: SweepState = sweep.state === 'scheduled' && dueAt !== null && dueAt <= now ? 'due' : sweep.state;

  const passed = dueAt === null ? 0 : 1 - (dueAt - now) / (sweep.everyHours * 3_600_000);
  // Empty before the first search and while paused; full once it is due.
  const progress = state === 'scheduled' ? Math.min(1, Math.max(0, passed)) : state === 'paused' || state === 'never' ? 0 : 1;

  let detail: string | null = null;
  if (state === 'overdue' && dueAt !== null) detail = `by ${shortSpan(now - dueAt)}`;
  else if (state === 'due') detail = 'waiting for your agent';
  else if (state === 'needs_you') detail = 'sign in on the site';
  else if (state === 'paused') detail = null;
  const word = state === 'scheduled' && dueAt !== null ? `Next in ${shortSpan(dueAt - now)}` : STATES[state].word;
  return { state, word, detail, progress };
}

/** A job site's row, and under it, when the site asked for a sign-in, the note the page passes in. */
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
  const counts = checkCounts(site);

  const { state, word, detail, progress } = liveSweep(site.sweep, now);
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

  return (
    <>
      <tr id={`site-${site.id}`} className={cn(ROW, 'scroll-mt-20', alert ? 'border-b-0' : '', site.enabled ? '' : 'text-muted')} aria-busy={pending}>
        {/* Site: logo, name, and one meta line (address · jobs · who added it · what to look for). */}
        <th scope="row" className={cn(CELL, 'min-w-0 pl-5 text-left font-normal @max-4xl:-order-1 @max-4xl:shrink-0 @max-4xl:basis-[calc(100%-142px-0.75rem)]')}>
          <div className="flex min-w-0 items-center gap-3">
            {/* The logo opens the site, like its address. */}
            {href ? (
              <a href={href} target="_blank" rel="noreferrer noopener" aria-label={`Open ${site.name} in a new tab`} className="shrink-0">
                <SourcePicture platform="web" site={site} className="size-6" />
              </a>
            ) : (
              <SourcePicture platform="web" site={site} className="size-6" />
            )}
            <div className="min-w-0 flex-1">
              {/* The whole name in a hint, for when the line cuts it off. */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <p className="truncate text-sm font-bold">{site.name}</p>
                </TooltipTrigger>
                <TooltipContent>{site.name}</TooltipContent>
              </Tooltip>
              {/* Relative, so the screen-reader-only "Looking for:" (absolute) is clipped with the line instead of widening the page. */}
              <p className="relative truncate text-xs text-muted">
                {href ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <a href={href} target="_blank" rel="noreferrer noopener" className="underline">
                        {site.url.replace(/^https?:\/\/(www\.)?/, '')}
                      </a>
                    </TooltipTrigger>
                    <TooltipContent>{site.url}</TooltipContent>
                  </Tooltip>
                ) : null}
                <span className="num">
                  {href ? ' · ' : ''}
                  {site.jobCount} {site.jobCount === 1 ? 'job' : 'jobs'} found
                </span>
                {site.createdBy === 'agent' ? ' · added by agent' : ''}
                {' · '}
                <span className="sr-only">Looking for: </span>
                {site.searchFor ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span>{site.searchFor}</span>
                    </TooltipTrigger>
                    <TooltipContent>{site.searchFor}</TooltipContent>
                  </Tooltip>
                ) : (
                  'anything that fits you'
                )}
              </p>
              <ReaderLine site={site} />
              {/* Always present so screen readers announce each action's result; hidden while empty. */}
              <p role="status" className={cn('text-xs empty:hidden', result && !result.ok ? 'text-red' : 'text-muted')}>
                {pending ? 'Saving…' : result?.message}
              </p>
            </div>
          </div>
        </th>

        {/* Status: the state in a word with its timing, over a bar that fills towards the next search (Tolu, 23 Dec 2026). */}
        <td className={cn(CELL, '@max-4xl:min-w-0 @max-4xl:flex-1')}>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className={cn('shrink-0 font-medium whitespace-nowrap', tone === 'red' && 'text-red-deep', tone === 'muted' && 'font-normal text-muted')} suppressHydrationWarning>
              {word}
            </span>
            {detail ? (
              <span className="num min-w-0 truncate text-xs text-muted" suppressHydrationWarning>
                {detail}
              </span>
            ) : null}
          </div>
          <span
            role="progressbar"
            aria-label={`Time to the next search of ${site.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="time-bar mt-1.5 max-w-[15rem]"
            suppressHydrationWarning
          >
            <span className={tone === 'red' ? 'bg-red' : 'bg-ink'} style={{ transform: `scaleX(${progress.toFixed(3)})` }} suppressHydrationWarning />
          </span>
        </td>

        {/* Every: the interval, editable in place. */}
        <td className={cn(CELL, '@max-4xl:shrink-0')}>
          <Select
            value={String(site.sweep.everyHours)}
            disabled={pending}
            onValueChange={(value) => {
              run(() => setSiteSweepHours(site.id, Number(value)));
            }}
          >
            <SelectTrigger aria-label={`Search ${site.name} every`} className="num h-8 min-h-8 w-auto gap-1.5 px-2.5 py-0 text-xs">
              {/* Children so the server sends the label too; without them it is blank until the page hydrates. */}
              <SelectValue>{site.sweep.everyHours} h</SelectValue>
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
        </td>

        {/* Last sweep: how long ago, and the agent's note in a popover. Phones (a list under 32 rem) show only the note icon. */}
        <td className={cn(CELL, '@max-4xl:flex @max-4xl:shrink-0 @max-4xl:justify-center @max-lg:w-8')}>
          <div className="flex items-center gap-1.5 text-xs whitespace-nowrap text-muted">
            <span className="num @max-lg:hidden">
              <TimeAgo iso={site.lastCheckedAt} never="Not yet" />
            </span>
            {site.lastCheckNote ? (
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Read the agent's note for ${site.name}`} className={cn('-my-1 size-6', state === 'needs_you' && 'text-red')}>
                    <NotepadText aria-hidden className="size-4" strokeWidth={1.5} />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 max-w-[calc(100vw-1rem)] p-0">
                  <p className="border-b border-line px-3 py-2 text-xs font-bold">
                    {site.sweptBy === 'gateway' ? 'What Job Gateway found' : 'What your agent said'}
                    {site.lastCheckedAt ? (
                      <span className="num font-normal text-muted">
                        {' · '}
                        <TimeAgo iso={site.lastCheckedAt} />
                      </span>
                    ) : null}
                  </p>
                  <p className="max-h-64 overflow-y-auto px-3 py-2 text-[0.8125rem] leading-normal whitespace-pre-wrap">{site.lastCheckNote}</p>
                  {/* The agent's counts stay out of the row (Tolu, 19 Dec 2026): only here, small and muted. */}
                  {counts ? <p className="num border-t border-line-soft px-3 py-2 text-xs text-muted">{counts}</p> : null}
                </PopoverContent>
              </Popover>
            ) : null}
          </div>
        </td>

        {/* Actions, fixed widths so they line up: Search now (Watch when the site is off) and More. */}
        <td className={cn(CELL, 'pr-5 @max-4xl:-order-1 @max-4xl:shrink-0')}>
          <div className="flex items-center justify-end gap-1.5">
            {site.enabled ? (
              <Button
                type="button"
                size="sm"
                className="w-26"
                aria-label={hosted ? `Search ${site.name} in the next run` : `Search ${site.name} now`}
                disabled={pending || state === 'due'}
                onClick={() => {
                  run(() => sweepSiteNow(site.id));
                }}
              >
                {hosted ? 'Search next' : 'Search now'}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="w-26"
                aria-label={`Watch ${site.name}`}
                disabled={pending}
                onClick={() => {
                  run(() => setJobSiteEnabled(site.id, true));
                }}
              >
                Watch
              </Button>
            )}
            <Popover
              open={menuOpen}
              onOpenChange={(open) => {
                setMenuOpen(open);
                if (!open) setView('list');
              }}
            >
              <PopoverTrigger asChild>
                <Button type="button" size="sm" className="w-8 px-0" aria-label={`More for ${site.name}`}>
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
        </td>
      </tr>
      {alert ? (
        <tr className="border-b border-line-soft @max-4xl:block @max-4xl:px-5 @max-4xl:pb-3">
          {/* Under the name on a laptop; full width under the two lines on a phone. */}
          <td colSpan={5} className="pr-4 pb-2.5 pl-13 @max-4xl:block @max-4xl:p-0">
            {alert}
          </td>
        </tr>
      ) : null}
    </>
  );
}
