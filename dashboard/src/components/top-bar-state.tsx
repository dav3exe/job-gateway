'use client';

import { useQuery } from '@tanstack/react-query';
import { Bot, Settings } from 'lucide-react';
import Link from 'next/link';
import { onOurServer, useCopySyncedAt, useDataSource, useJobsApi } from '@/components/data-source';
import { SourceIcon } from '@/components/source-icon';
import { TimeAgo } from '@/components/time-ago';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatFull, formatWhen } from '@/lib/format';
import { browserGateway } from '@/lib/gateway-browser';
import { usePairedDevice } from '@/lib/gateway-pairing';
import { gatewayKeys } from '@/lib/query-keys';

/*
 * The top bar's live parts (the chat apps, the agent, and the counts on the Sources and Gateway tabs), read
 * from the gateway in the browser with this browser's paired secret (H4). They share their queries with
 * the pages, so a change made on a page shows here at once.
 */

/**
 * One chat app, shown on its icon alone like the agent (Tolu, 11 Dec 2026), with a mark at its bottom right,
 * set mostly outside the icon so the icon stays whole: connected, the number of chats watched in small white
 * numerals (no background; an ink edge, the bar's own colour, keeps them readable where they touch the
 * icon); paused, two white pause bars, edged the same way; anything else (connecting, closed, logged out),
 * a red square, the connection indicator. The words are in the hint and for screen readers, so the state is
 * never colour alone. It links to the switches on Sources.
 */
function AppState({
  platform,
  name,
  state,
  watching,
  pausedAt,
}: {
  platform: 'whatsapp' | 'telegram';
  name: string;
  state: string;
  watching: number;
  pausedAt: string | null;
}) {
  const chats = `${String(watching)} chat${watching === 1 ? '' : 's'}`;
  const words =
    state === 'open'
      ? `${name} is connected and watching ${chats}`
      : state === 'paused'
        ? `${name} is paused and not reading new messages. Turn it back on from the Sources page.`
        : state === 'logged_out'
          ? `${name} was unlinked from your phone. Link it again from the Sources page.`
          : `${name} is ${state === 'closed' ? 'disconnected' : state}`;
  // A 1 px ink edge around the white mark, drawn as text shadows so there is no box behind it.
  // The count is placed by its left edge, so one digit and two start the same distance from the icon.
  const edge = '[text-shadow:1px_0_0_var(--color-ink),-1px_0_0_var(--color-ink),0_1px_0_var(--color-ink),0_-1px_0_var(--color-ink)]';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href="/sources#chat-apps" className="flex min-h-10 items-center text-white">
          <span aria-hidden className="relative inline-flex">
            <SourceIcon platform={platform} tone="light" className="size-4" />
            {state === 'open' ? (
              <span className={`num absolute -bottom-1.5 left-[calc(100%-1px)] text-[0.625rem] leading-none font-bold text-white ${edge}`}>{watching}</span>
            ) : state === 'paused' ? (
              // Two bars with a clear gap: a filled pause glyph this small reads as a stop square.
              <svg viewBox="0 0 9 9" className="absolute -right-2 -bottom-1.5 size-[0.5625rem] overflow-visible">
                <rect x="0.5" y="0" width="2.5" height="9" fill="white" stroke="var(--color-ink)" strokeWidth="1" paintOrder="stroke" />
                <rect x="6" y="0" width="2.5" height="9" fill="white" stroke="var(--color-ink)" strokeWidth="1" paintOrder="stroke" />
              </svg>
            ) : (
              <span className="absolute -right-1 -bottom-0.5 inline-block size-2 bg-red ring-2 ring-ink" />
            )}
          </span>
          <span className="sr-only">{words}</span>
        </Link>
      </TooltipTrigger>
      <TooltipContent>
        {words}
        {state === 'paused' && pausedAt ? <> Paused <TimeAgo iso={pausedAt} />.</> : null}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The agent, shown on the robot icon alone (Tolu, 11 Dec 2026), with a red circle at its bottom right:
 * working (it made a call in the last 90 s), a slightly bigger circle holds a slowly turning gear (a turning arc
 * read as loading or reconnecting, Tolu, 15 Dec 2026); listening (its watcher
 * holds an event stream open), the circle counts the agents; neither, the robot turns a lighter red with a
 * line through it, because new jobs, due sweeps and dictations wait until someone starts one. The words are
 * in the hint and for screen readers.
 */
function AgentState({ listening, since, working, lastActivityAt }: { listening: number; since: string | null; working: boolean; lastActivityAt: string | null }) {
  const on = listening > 0 || working;
  const listeningWords = `${String(listening)} AI agent${listening === 1 ? ' is' : 's are'} listening for new jobs`;
  // Working: the count only when more than one agent is listening (the gear has no room for it; Tolu, 15 Dec 2026).
  const words = working
    ? `Your AI agent is working.${listening > 1 ? ` ${listeningWords}.` : ''}`
    : listening > 0
      ? listeningWords
      : 'No AI agent is listening, so new jobs and website searches are waiting. The Gateway page shows how to start one.';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href="/gateway#agent" className="flex min-h-10 items-center text-white">
          {/* 22 px box: lucide draws the robot 16 of 24 units tall, so this matches the 16 px WhatsApp and Telegram marks. */}
          <span aria-hidden className={`relative inline-flex ${on ? '' : 'text-red-soft'}`}>
            <Bot className="-my-0.5 size-[1.375rem]" strokeWidth={1.75} />
            {working ? (
              // A slowly turning gear while the agent works; held still under reduced motion, where it still reads as work.
              <span className="absolute -right-1.5 -bottom-1 inline-flex size-4 items-center justify-center rounded-full bg-red text-white ring-2 ring-ink">
                <Settings className="size-3 animate-[spin_2.4s_linear_infinite] motion-reduce:animate-none" strokeWidth={2.25} />
              </span>
            ) : on ? (
              <span className="num absolute -right-1.5 -bottom-1 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-red px-0.5 text-[0.625rem] leading-none font-bold text-white ring-2 ring-ink">
                {listening}
              </span>
            ) : (
              // The line through it, with an ink edge so it stands off the robot's own lines.
              <svg viewBox="0 0 22 22" className="absolute inset-0 -my-0.5 size-[1.375rem]">
                <line x1="3" y1="3" x2="19" y2="19" stroke="var(--color-ink)" strokeWidth="4.5" strokeLinecap="round" />
                <line x1="3" y1="3" x2="19" y2="19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            )}
          </span>
          <span className="sr-only">{words}</span>
        </Link>
      </TooltipTrigger>
      <TooltipContent>
        {words}
        {working && lastActivityAt ? <> Last action <TimeAgo iso={lastActivityAt} />.</> : !working && listening > 0 && since ? <> Since <TimeAgo iso={since} />.</> : null}
      </TooltipContent>
    </Tooltip>
  );
}

/** On a copy: how old it is, always in sight, with the exact time read out and in the hint. */
function CopyAge() {
  const syncedAt = useCopySyncedAt();
  if (!syncedAt) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href="/gateway" className="num flex min-h-10 items-center text-white underline-offset-2 hover:underline">
          As of {formatWhen(syncedAt)}
          <span className="sr-only">{`, ${formatFull(syncedAt)}, when your gateway last updated these website jobs`}</span>
        </Link>
      </TooltipTrigger>
      <TooltipContent>Your gateway last updated your website jobs on {formatFull(syncedAt)}</TooltipContent>
    </Tooltip>
  );
}

/** Live connection state, read in the browser and kept fresh by the minute refresh and the gateway's events. */
export function ConnectionState() {
  const device = usePairedDevice();
  const source = useDataSource();
  const query = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => browserGateway.health(), enabled: Boolean(device) && source === 'gateway' });
  if (source === 'copy') return <CopyAge />;
  if (source === 'hosted') {
    return (
      <Link href="/gateway" className="flex min-h-10 items-center text-white underline-offset-2 hover:underline">
        Job websites only
      </Link>
    );
  }
  // Before this browser is paired there is nothing to ask the gateway yet; the page shows Connect.
  if (!device) return null;
  if (source === 'gateway' && query.isPending) return <span className="text-faint">Checking connection…</span>;
  const health = source === 'gateway' ? query.data : undefined;
  if (!health) {
    return (
      <span className="flex items-center gap-1.5" role="status">
        <span aria-hidden className="inline-block size-2 bg-red" />
        Gateway not running
      </span>
    );
  }
  return (
    // Wide enough for a two-digit count that hangs off an icon's bottom right.
    <span className="flex items-center gap-5" role="status">
      {health.whatsapp !== 'off' ? (
        <AppState platform="whatsapp" name="WhatsApp" state={health.whatsapp} watching={health.watching.whatsapp} pausedAt={health.pausedAt.whatsapp} />
      ) : null}
      {health.telegram !== 'off' ? (
        <AppState platform="telegram" name="Telegram" state={health.telegram} watching={health.watching.telegram} pausedAt={health.pausedAt.telegram} />
      ) : null}
      <AgentState listening={health.agents.listening} since={health.agents.since} working={health.agents.working} lastActivityAt={health.agents.lastActivityAt} />
      {/* Laptops only: below 1024 px the bar keeps to one line (the Gateway page says it too). */}
      <span className="hidden text-faint lg:inline">
        last message <TimeAgo iso={health.lastMessageReceivedAt} />
      </span>
    </span>
  );
}

/** A red count on the Sources tab when job sites are overdue, never swept or need you; nothing otherwise. */
export function SweepBadge() {
  const source = useDataSource();
  const api = useJobsApi();
  const query = useQuery({ queryKey: gatewayKeys.sweepSummary(), queryFn: () => api.sweepSummary().catch(() => null), enabled: source === 'gateway' || onOurServer(source) });
  const summary = query.data;
  if (!summary || summary.attention === 0) return null;
  const words = [
    summary.overdue ? `${String(summary.overdue)} overdue` : '',
    summary.never ? `${String(summary.never)} never swept` : '',
    summary.needs_you ? `${String(summary.needs_you)} need you` : '',
  ].filter(Boolean).join(', ');
  return (
    <span className="nav-badge num relative ml-1 inline-flex h-4 min-w-4 max-md:absolute max-md:top-1 max-md:left-1/2 max-md:ml-2 max-[24.3125rem]:ml-1 items-center justify-center px-1 text-[0.6875rem] leading-none font-bold text-white">
      {summary.attention}
      <span className="sr-only">{` job sites: ${words}`}</span>
    </span>
  );
}

/** A count on the Gateway tab of the required setup steps still to do; it goes away once they are done (the layout leaves it out when the checklist is hidden). */
export function SetupBadge() {
  const device = usePairedDevice();
  const source = useDataSource();
  const query = useQuery({ queryKey: gatewayKeys.onboarding(), queryFn: () => browserGateway.onboarding().catch(() => null), enabled: Boolean(device) && source === 'gateway' });
  const onboarding = query.data;
  const left = onboarding ? onboarding.required - onboarding.done : 0;
  if (left <= 0) return null;
  return (
    <span className="nav-badge num relative ml-1 inline-flex h-4 min-w-4 max-md:absolute max-md:top-1 max-md:left-1/2 max-md:ml-2 max-[24.3125rem]:ml-1 items-center justify-center px-1 text-[0.6875rem] leading-none font-bold text-white">
      {left}
      <span className="sr-only">{` setup ${left === 1 ? 'step' : 'steps'} left`}</span>
    </span>
  );
}
