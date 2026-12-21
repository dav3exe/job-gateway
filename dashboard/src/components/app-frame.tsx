import { Suspense } from 'react';
import { AdminLink } from '@/components/admin-link';
import { AudioPlayerProvider } from '@/components/audio-player';
import { AutoRefresh } from '@/components/auto-refresh';
import { DataSourceProvider } from '@/components/data-source';
import { GatewayQueryProvider } from '@/components/gateway-provider';
import { PairingScope, SignOutForm } from '@/components/pairing-scope';
import { StickyHeader } from '@/components/sticky-header';
import { ConnectionState, SetupBadge, SweepBadge } from '@/components/top-bar-state';
import { TopNav } from '@/components/top-nav';
import { TooltipProvider } from '@/components/ui/tooltip';
import { authMode } from '@/lib/env';
import { isAdmin } from '@/lib/session';
import type { SessionSubject } from '@/lib/session-token';
import { isSetupHidden } from '@/lib/setup-hidden';
import { signOut } from '@/app/(app)/actions';

/** The Gateway tab's setup count, unless this browser hid the checklist (a cookie, read here on the server). */
async function SetupCount() {
  if (await isSetupHidden()) return null;
  return <SetupBadge />;
}

/** The Admin link, for admins only. */
async function AdminEntry() {
  return (await isAdmin()) ? <AdminLink /> : null;
}

/**
 * The signed-in frame: providers, the top bar and the main area. Shared by the job pages and the admin page;
 * each layout checks access itself before it renders this.
 */
export function AppFrame({ subject, children }: { subject: SessionSubject; children: React.ReactNode }) {
  const accounts = authMode() === 'accounts';
  return (
    <PairingScope scope={subject}>
      <GatewayQueryProvider>
        <DataSourceProvider accounts={accounts}>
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
              <div className="order-2 ml-auto flex items-center gap-2 pr-3 text-xs md:order-3 lg:gap-3">
                <ConnectionState />
                {/* No gap between these two: their own padding spaces them, and the bar stays one line for admins. */}
                <div className="flex items-center">
                  <Suspense fallback={null}>
                    <AdminEntry />
                  </Suspense>
                  <SignOutForm action={signOut} forgetPairings={accounts} />
                </div>
              </div>
            </StickyHeader>
            {/* Bottom padding leaves room for the docked voice note player. */}
            <main id="main" tabIndex={-1} className="p-2 pb-16 outline-none">
              {children}
            </main>
          </AudioPlayerProvider>
        </TooltipProvider>
        </DataSourceProvider>
      </GatewayQueryProvider>
    </PairingScope>
  );
}
