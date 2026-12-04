import { Suspense } from 'react';
import { AutoRefresh } from '@/components/auto-refresh';
import { TimeAgo } from '@/components/time-ago';
import { TopNav } from '@/components/top-nav';
import { gateway } from '@/lib/gateway';
import { requireSession } from '@/lib/session';
import { signOut } from './actions';
import Loading from './loading';

/** Live connection state: request-time data, so it streams in after the shell. */
async function ConnectionState() {
  await requireSession();
  const health = await gateway.health().catch(() => null);
  const connected = health?.whatsapp === 'open';
  const state = !health ? 'Gateway not running' : connected ? 'WhatsApp connected' : `WhatsApp ${health.whatsapp.replace('_', ' ')}`;
  return (
    <span className="flex items-center gap-1.5" role="status">
      <span aria-hidden className={`inline-block size-2 ${connected ? 'bg-white' : 'bg-red'}`} />
      {state}
      {health ? <span className="hidden text-faint sm:inline">· last message <TimeAgo iso={health.lastMessageReceivedAt} /></span> : null}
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
    <>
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
      <main id="main" tabIndex={-1} className="p-2 outline-none">
        <Suspense fallback={<Loading />}>
          <Guarded>{children}</Guarded>
        </Suspense>
      </main>
    </>
  );
}
