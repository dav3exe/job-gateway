import { Suspense } from 'react';
import { AudioPlayerProvider } from '@/components/audio-player';
import { AutoRefresh } from '@/components/auto-refresh';
import { SourceIcon } from '@/components/source-icon';
import { TimeAgo } from '@/components/time-ago';
import { TopNav } from '@/components/top-nav';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { gateway } from '@/lib/gateway';
import { requireSession } from '@/lib/session';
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
      <span className="hidden text-faint sm:inline">
        last message <TimeAgo iso={health.lastMessageReceivedAt} />
      </span>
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
            <TopNav />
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
