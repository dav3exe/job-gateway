import { Bot } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { AudioPlayerProvider } from '@/components/audio-player';
import { AutoRefresh } from '@/components/auto-refresh';
import { SourceIcon } from '@/components/source-icon';
import { TimeAgo } from '@/components/time-ago';
import { TopNav } from '@/components/top-nav';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { gateway } from '@/lib/gateway';
import { requireSession } from '@/lib/session';
import { isSetupHidden } from '@/lib/setup-hidden';
import { signOut } from './actions';
import Loading from './loading';

/**
 * One connected app: its icon and how many chats are watched there. When it is not connected the
 * count is replaced by a red square and the word, so a problem is never colour alone.
 */
function AppState({ platform, name, state, watching }: { platform: 'whatsapp' | 'telegram'; name: string; state: string; watching: number }) {
  const connected = state === 'open';
  const words = connected ? `${name} connected, watching ${String(watching)} chat${watching === 1 ? '' : 's'}` : `${name} ${state.replace('_', ' ')}`;
  return (
    <Tooltip>
      {/* Focusable so the hint is reachable by keyboard; the same words are in the sr-only text. */}
      <TooltipTrigger asChild>
        <span tabIndex={0} className="flex items-center gap-1">
          <SourceIcon platform={platform} tone="light" className="size-4" />
          {connected ? (
            <span className="num" aria-hidden>
              {watching}
            </span>
          ) : (
            <>
              <span aria-hidden className="inline-block size-2 bg-red" />
              <span aria-hidden>{state === 'logged_out' ? 'logged out' : 'off'}</span>
            </>
          )}
          <span className="sr-only">{words}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{words}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Whether an agent is listening for work (its watcher holds an event stream open). Without one,
 * new jobs, due sweeps and dictations wait until someone opens an agent session, so it is red.
 */
function AgentState({ listening, since }: { listening: number; since: string | null }) {
  const on = listening > 0;
  const words = on
    ? `Agent listening${listening > 1 ? ` (${String(listening)} watchers)` : ''}`
    : 'No agent listening: new jobs and due sweeps wait. See the Gateway page to start one.';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href="/gateway#agent" className="flex min-h-10 items-center gap-1 text-white">
          {/* 22 px box: lucide draws the robot 16 of 24 units tall, so this matches the 16 px WhatsApp and Telegram marks. */}
          <Bot aria-hidden className="size-[1.375rem] -my-0.5" strokeWidth={1.75} />
          {on ? (
            <span aria-hidden className="num">{listening}</span>
          ) : (
            <>
              <span aria-hidden className="inline-block size-2 bg-red" />
              <span aria-hidden>no agent</span>
            </>
          )}
          <span className="sr-only">{words}</span>
        </Link>
      </TooltipTrigger>
      <TooltipContent>
        {words}
        {on && since ? <> Since <TimeAgo iso={since} />.</> : null}
      </TooltipContent>
    </Tooltip>
  );
}

/** Live connection state: request-time data, so it streams in after the shell. */
async function ConnectionState() {
  await requireSession();
  const health = await gateway.health().catch(() => null);
  if (!health) {
    return (
      <span className="flex items-center gap-1.5" role="status">
        <span aria-hidden className="inline-block size-2 bg-red" />
        Gateway not running
      </span>
    );
  }
  return (
    <span className="flex items-center gap-3" role="status">
      <AppState platform="whatsapp" name="WhatsApp" state={health.whatsapp} watching={health.watching.whatsapp} />
      {health.telegram !== 'off' ? <AppState platform="telegram" name="Telegram" state={health.telegram} watching={health.watching.telegram} /> : null}
      <AgentState listening={health.agents.listening} since={health.agents.since} />
      <span className="hidden text-faint sm:inline">
        last message <TimeAgo iso={health.lastMessageReceivedAt} />
      </span>
    </span>
  );
}

/** A red count on the Sources tab when job sites are overdue, never swept or need you; nothing otherwise. */
async function SweepBadge() {
  await requireSession();
  const summary = await gateway.sweepSummary().catch(() => null);
  if (!summary || summary.attention === 0) return null;
  const words = [
    summary.overdue ? `${String(summary.overdue)} overdue` : '',
    summary.never ? `${String(summary.never)} never swept` : '',
    summary.needs_you ? `${String(summary.needs_you)} need you` : '',
  ].filter(Boolean).join(', ');
  return (
    <span className="nav-badge num relative ml-1 inline-flex h-4 min-w-4 items-center justify-center px-1 text-[0.6875rem] leading-none font-bold text-white">
      {summary.attention}
      <span className="sr-only">{` job sites: ${words}`}</span>
    </span>
  );
}

/** A count on the Gateway tab of the required setup steps still to do; it goes away once they are done or the checklist is hidden. */
async function SetupBadge() {
  await requireSession();
  if (await isSetupHidden()) return null;
  const onboarding = await gateway.onboarding().catch(() => null);
  const left = onboarding ? onboarding.required - onboarding.done : 0;
  if (left <= 0) return null;
  return (
    <span className="nav-badge num relative ml-1 inline-flex h-4 min-w-4 items-center justify-center px-1 text-[0.6875rem] leading-none font-bold text-white">
      {left}
      <span className="sr-only">{` setup ${left === 1 ? 'step' : 'steps'} left`}</span>
    </span>
  );
}

/** Nothing below renders until the session is verified (proxy.ts only redirects early). */
async function Guarded({ children }: { children: React.ReactNode }) {
  await requireSession();
  return children;
}

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <TooltipProvider>
      <AudioPlayerProvider>
        <AutoRefresh />
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {/* Narrow screens: brand and connection share the first line, tabs take one scrollable row below. */}
        <header className="flex flex-wrap items-center bg-ink pl-3 text-white">
          <span className="order-1 mr-3 py-2 text-sm font-bold sm:py-0">Job gateway</span>
          <div className="order-3 w-full sm:order-2 sm:w-auto">
            <TopNav
              badges={{
                '/sources': (
                  <Suspense fallback={null}>
                    <SweepBadge />
                  </Suspense>
                ),
                '/gateway': (
                  <Suspense fallback={null}>
                    <SetupBadge />
                  </Suspense>
                ),
              }}
            />
          </div>
          <div className="order-2 ml-auto flex items-center gap-2 px-3 text-xs sm:order-3 sm:gap-3">
            <Suspense fallback={<span className="text-faint">Checking connection…</span>}>
              <ConnectionState />
            </Suspense>
            <form action={signOut}>
              <button type="submit" className="min-h-10 px-2 text-xs text-white underline-offset-2 hover:underline">
                Sign out
              </button>
            </form>
          </div>
        </header>
        {/* Bottom padding leaves room for the docked voice note player. */}
        <main id="main" tabIndex={-1} className="p-2 pb-16 outline-none">
          <Suspense fallback={<Loading />}>
            <Guarded>{children}</Guarded>
          </Suspense>
        </main>
      </AudioPlayerProvider>
    </TooltipProvider>
  );
}
