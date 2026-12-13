import { LogOut } from 'lucide-react';
import { Suspense } from 'react';
import { AudioPlayerProvider } from '@/components/audio-player';
import { AutoRefresh } from '@/components/auto-refresh';
import { GatewayGate, GatewayQueryProvider } from '@/components/gateway-provider';
import { StickyHeader } from '@/components/sticky-header';
import { ConnectionState, SetupBadge, SweepBadge } from '@/components/top-bar-state';
import { TopNav } from '@/components/top-nav';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { requireSession } from '@/lib/session';
import { isSetupHidden } from '@/lib/setup-hidden';
import { signOut } from './actions';
import Loading from './loading';

/** The Gateway tab's setup count, unless this browser hid the checklist (a cookie, read here on the server). */
async function SetupCount() {
  if (await isSetupHidden()) return null;
  return <SetupBadge />;
}

/** Nothing below renders until the session is verified (proxy.ts only redirects early). */
async function Guarded({ children }: { children: React.ReactNode }) {
  await requireSession();
  return children;
}

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <GatewayQueryProvider>
      <TooltipProvider>
        <AudioPlayerProvider>
          <AutoRefresh />
          <a href="#main" className="skip-link">
            Skip to content
          </a>
          {/* Below 768 px: brand and connection share the first line, the tabs a row of six icon columns below. */}
          <StickyHeader className="flex flex-wrap items-center bg-ink pl-3 text-white">
            <span className="order-1 mr-3 py-2 text-sm font-bold md:py-0">Job gateway</span>
            {/* Phones: the tab columns run edge to edge, out from under the header's left padding. */}
            <div className="order-3 -ml-3 w-[calc(100%+0.75rem)] md:order-2 md:ml-0 md:w-auto">
              <TopNav
                badges={{
                  '/sources': <SweepBadge />,
                  '/gateway': (
                    <Suspense fallback={null}>
                      <SetupCount />
                    </Suspense>
                  ),
                }}
              />
            </div>
            <div className="order-2 ml-auto flex items-center gap-2 px-3 text-xs md:order-3 md:gap-3">
              <ConnectionState />
              <form action={signOut}>
                {/* Below 1024 px an icon (its words for screen readers and in the hint), so the bar stays one line. */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button type="submit" className="flex min-h-10 min-w-10 items-center justify-center px-2 text-xs text-white underline-offset-2 hover:underline">
                      <LogOut aria-hidden className="size-4 lg:hidden" strokeWidth={1.75} />
                      <span className="max-lg:sr-only">Sign out</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="lg:hidden">Sign out</TooltipContent>
                </Tooltip>
              </form>
            </div>
          </StickyHeader>
          {/* Bottom padding leaves room for the docked voice note player. */}
          <main id="main" tabIndex={-1} className="p-2 pb-16 outline-none">
            <Suspense fallback={<Loading />}>
              <Guarded>
                <GatewayGate>{children}</GatewayGate>
              </Guarded>
            </Suspense>
          </main>
        </AudioPlayerProvider>
      </TooltipProvider>
    </GatewayQueryProvider>
  );
}
