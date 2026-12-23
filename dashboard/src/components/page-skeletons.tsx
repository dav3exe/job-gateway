'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { onOurServer, useDataSource, usePaired } from '@/components/data-source';
import { Skel, SkelHeader, SkelLines, SkelModule, SkelPage, SkelRows, SkelTabs } from '@/components/skeleton';
import { cn } from '@/lib/utils';

/**
 * Every page's loading state, in the shape of the page that replaces it, so nothing jumps and the shimmer says
 * "loading". Two shapes exist for most pages, because the page itself differs:
 * - "gateway": this browser reads the paired gateway (chats, alert emails, the full Gateway page);
 * - "website": website jobs from our server, with no gateway or a copy of it (fewer modules, other titles).
 * Which one is chosen by RouteSkeleton, from the page and the settled data source (see lib/settled-source.ts).
 */
type Shape = 'gateway' | 'website';

const Head = SkelHeader;

function HomeSkeleton({ shape }: { shape: Shape }) {
  return (
    <SkelPage label="Home" className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <div className="lg:col-span-12">
        <Head intro={1} />
      </div>
      <div aria-hidden="true" className="module grid grid-cols-5 divide-x divide-line lg:col-span-12">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="min-w-0 px-2 py-2.5 sm:px-4 sm:py-4">
            <Skel className="h-3 w-3/4 sm:w-2/3" />
            <Skel className="mt-2 h-6 w-8 sm:mt-3 sm:h-8 sm:w-10" />
          </div>
        ))}
      </div>
      <SkelModule title="New jobs" className="lg:col-span-8">
        <SkelRows count={6} />
      </SkelModule>
      <div className="flex min-w-0 flex-col gap-4 sm:gap-6 lg:col-span-4">
        <SkelModule title="What your agent did">
          <SkelRows count={3} badge />
        </SkelModule>
        <SkelModule title={shape === 'website' ? 'At a glance' : 'Gateway'}>
          <div className="flex flex-col gap-3 px-4 py-3">
            <SkelLines lines={3} />
          </div>
        </SkelModule>
      </div>
    </SkelPage>
  );
}

function ProfileSkeleton() {
  return (
    <SkelPage label="Your profile" className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <div className="lg:col-span-12">
        <Head title="Your profile" intro={2} />
      </div>
      <SkelModule title="Contact details" className="lg:col-span-5">
        <div className="px-4 py-3">
          <SkelLines lines={6} />
        </div>
      </SkelModule>
      <SkelModule title="Experience and skills" className="lg:col-span-7">
        <SkelRows count={6} badge={false} />
      </SkelModule>
    </SkelPage>
  );
}

function JobsSkeleton({ shape }: { shape: Shape }) {
  return (
    <SkelPage label="Jobs" className="is-fitted flex flex-col">
      <Head title="Jobs" intro={2} />
      <div aria-hidden="true" className="flex flex-col gap-4 sm:gap-6 lg:flex-row lg:items-center">
        <SkelTabs widths={['w-20', 'w-32']} />
        <div className="flex flex-wrap items-center gap-2">
          <SkelTabs widths={['w-16', 'w-28', 'w-16', 'w-20', 'w-16']} />
          {shape === 'gateway' ? <Skel className="h-9 w-32" /> : null}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        <SkelModule title="New jobs" className="lg:col-span-5">
          <SkelRows count={7} />
        </SkelModule>
        <SkelModule title="Selected job" className="hidden lg:col-span-7 lg:block">
          <div className="flex flex-col gap-4 px-4 py-4">
            <Skel className="h-6 w-2/3" />
            <Skel className="h-3.5 w-1/3" />
            <div className="flex gap-2">
              <Skel className="h-9 w-24" />
              <Skel className="h-9 w-24" />
              <Skel className="h-9 w-24" />
            </div>
            <SkelLines lines={8} />
          </div>
        </SkelModule>
      </div>
    </SkelPage>
  );
}

function AgentSkeleton({ shape }: { shape: Shape }) {
  return (
    <SkelPage label="your agent" className="flex flex-col">
      <Head title="Your agent" intro={2} />
      {shape === 'website' ? (
        <SkelModule title="Agent key">
          <div className="flex flex-col gap-4 px-4 py-4">
            <SkelLines lines={2} />
            <div className="flex flex-col gap-2">
              <Skel className="h-3.5 w-48" />
              <Skel className="h-3.5 w-56" />
              <Skel className="h-3.5 w-52" />
            </div>
            <div className="flex gap-2">
              <Skel className="h-9 w-28" />
              <Skel className="h-9 w-28" />
            </div>
          </div>
        </SkelModule>
      ) : null}
      <SkelModule title={shape === 'website' ? 'Instructions for your agent' : 'What your agent follows'}>
        <div className="flex flex-col gap-3 px-4 py-4">
          <SkelLines lines={4} />
        </div>
      </SkelModule>
      <SkelModule title="Notifications">
        <div className="flex flex-col gap-5 px-4 py-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skel className="size-4 shrink-0" />
              <Skel className="h-3.5 w-64 max-w-full" />
            </div>
          ))}
          <div className="flex gap-2">
            <Skel className="h-9 w-40" />
            <Skel className="h-9 w-28" />
          </div>
        </div>
      </SkelModule>
      <SkelModule title="Skills for your agent">
        <SkelRows count={2} badge />
      </SkelModule>
      <SkelModule title="Every decision">
        <SkelRows count={4} badge />
      </SkelModule>
    </SkelPage>
  );
}

/** The Sources page's tabs differ from each other: chats beside a side column, then two full-width lists. */
function SourcesSkeleton({ shape }: { shape: Shape }) {
  const tab = useSearchParams().get('tab');
  const title = 'Where your jobs come from';
  if (shape === 'website') {
    return (
      <SkelPage label="your job websites" className="flex flex-col">
        <Head title={title} intro={2} />
        <SitesModule />
      </SkelPage>
    );
  }
  return (
    <SkelPage label="your sources" className="flex flex-col">
      <Head title={title} intro={2} />
      <SkelTabs widths={['w-24', 'w-36', 'w-40']} />
      {tab === 'sites' ? (
        <SitesModule />
      ) : tab === 'inboxes' ? (
        <SkelModule title="Your alert inboxes">
          <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-3">
            <Skel className="h-4 w-44" />
            <Skel className="h-9 w-32" />
          </div>
          <SkelRows count={2} picture badge={false} />
        </SkelModule>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-4 sm:gap-6 lg:col-span-8">
            <SkelModule title="Watching">
              <SkelRows count={3} picture badge={false} />
            </SkelModule>
            <SkelModule title="All chats">
              <div className="flex flex-wrap items-end gap-3 border-b border-line-soft px-4 py-3">
                <Skel className="h-9 w-64 max-w-full flex-1" />
                <Skel className="h-9 w-40" />
                <Skel className="h-9 w-20" />
              </div>
              <SkelRows count={4} picture />
            </SkelModule>
          </div>
          <div className="flex min-w-0 flex-col gap-4 sm:gap-6 lg:col-span-4">
            <SkelModule title="Good to know">
              <div className="flex flex-col gap-4 px-4 py-4">
                <SkelLines lines={3} />
                <SkelLines lines={2} />
                <SkelLines lines={3} />
              </div>
            </SkelModule>
            <SkelModule title="Chat apps">
              <SkelRows count={2} picture badge={false} />
            </SkelModule>
          </div>
        </div>
      )}
    </SkelPage>
  );
}

function SitesModule() {
  return (
    <SkelModule title="Your job websites">
      <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-3">
        <Skel className="h-4 w-40" />
        <Skel className="h-9 w-36" />
      </div>
      <div aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="flex items-center gap-3 border-b border-line-soft px-4 py-3 last:border-b-0">
            <Skel className="size-8 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skel className="h-3.5 w-1/3" />
              <Skel className="h-3 w-1/2" />
            </div>
            <Skel className="hidden h-4 w-36 sm:block" />
            <Skel className="h-9 w-24 shrink-0" />
          </div>
        ))}
      </div>
    </SkelModule>
  );
}

function GatewaySkeleton() {
  return (
    <SkelPage label="the gateway" className="flex flex-col">
      <Head title="Gateway" intro={1} />
      <SkelModule title="Set up your gateway">
        <div className="flex items-center gap-3 border-b border-line-soft px-4 py-3">
          <Skel className="h-3.5 w-40" />
          <Skel className="h-1 flex-1" />
          <Skel className="h-9 w-28" />
        </div>
        <SkelRows count={5} badge />
      </SkelModule>
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        <SkelModule title="Connections" className="lg:col-span-5">
          <SkelRows count={4} picture badge={false} />
        </SkelModule>
        <SkelModule title="Instructions for your agent" className="lg:col-span-7">
          <div className="flex flex-col gap-4 px-4 py-4">
            <Skel className="h-9 w-56" />
            <Skel className="h-32 w-full" />
            <div className="flex gap-2">
              <Skel className="h-9 w-20" />
              <Skel className="h-9 w-24" />
            </div>
          </div>
        </SkelModule>
      </div>
      <SkelModule title="Website jobs on your phone">
        <div className="flex flex-col gap-4 px-4 py-4">
          <SkelLines lines={3} className="max-w-xl" />
          <Skel className="h-9 w-32" />
        </div>
      </SkelModule>
      <SkelModule title="Message history">
        <div className="flex flex-col gap-4 px-4 py-4">
          <SkelLines lines={2} className="max-w-xl" />
          <Skel className="h-9 w-40" />
        </div>
      </SkelModule>
      {['What it can capture', 'How to start an agent', 'Get the app for another computer', 'Good to know'].map((title) => (
        <SkelModule key={title} title={title}>
          <span className="sr-only" />
        </SkelModule>
      ))}
    </SkelPage>
  );
}

function MessagesSkeleton() {
  return (
    <SkelPage label="your messages" className="flex flex-col">
      <Head title="Messages" intro={1} />
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]">
        <SkelModule title="Chats">
          <div className="border-b border-line-soft px-4 py-3">
            <Skel className="h-9 w-full" />
          </div>
          <SkelRows count={6} picture badge={false} />
        </SkelModule>
        <SkelModule title="Conversation" className="hidden lg:block">
          <ConversationBody />
        </SkelModule>
      </div>
    </SkelPage>
  );
}

/** The messages in an open chat, as bubbles of different widths on a day line. */
export function ConversationBody() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4 px-4 py-4">
      <Skel className="mx-auto h-5 w-24" />
      {['w-3/5', 'w-4/5', 'w-1/2', 'w-2/3', 'w-3/4'].map((width, index) => (
        <div key={index} className={cn('flex flex-col gap-2 border border-line-soft p-3', width)}>
          <Skel className="h-3 w-24" />
          <SkelLines lines={index % 2 === 0 ? 3 : 2} />
        </div>
      ))}
    </div>
  );
}

function SearchSkeleton() {
  const searching = Boolean(useSearchParams().get('q'));
  return (
    <SkelPage label="search" className="flex flex-col">
      <Head title="Search" intro={1} />
      <div aria-hidden="true" className="flex flex-col gap-2">
        <div className="flex gap-2">
          <Skel className="h-9 flex-1" />
          <Skel className="h-9 w-24" />
        </div>
        <SkelTabs widths={['w-16', 'w-24', 'w-24', 'w-28']} />
      </div>
      {searching ? (
        <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-[minmax(20rem,30rem)_minmax(0,1fr)]">
          <SkelModule title="Results">
            <SkelRows count={6} badge={false} />
          </SkelModule>
          <SkelModule title="Selected" className="hidden lg:block">
            <ConversationBody />
          </SkelModule>
        </div>
      ) : (
        <SkelModule title="What you can find">
          <div className="flex flex-col gap-4 px-4 py-4">
            <SkelLines lines={3} className="max-w-xl" />
            <div aria-hidden="true" className="flex flex-wrap gap-2">
              <Skel className="h-8 w-36" />
              <Skel className="h-8 w-44" />
              <Skel className="h-8 w-40" />
            </div>
          </div>
        </SkelModule>
      )}
    </SkelPage>
  );
}

/** For a page that needs the gateway, while it is still being found out whether this browser can reach one. */
function ConnectSkeleton({ title }: { title: string }) {
  return (
    <SkelPage label={title} className="is-narrow flex flex-col">
      <Head title={title} intro={3} />
      <div aria-hidden="true" className="module">
        <div className="flex flex-col gap-3 px-4 py-4">
          <SkelLines lines={2} />
          <div className="flex items-center justify-between gap-3 border-t border-line-soft pt-3">
            <Skel className="h-4 w-40" />
            <Skel className="h-9 w-36" />
          </div>
        </div>
      </div>
      <SkelModule title="Your gateway">
        <div className="flex flex-col gap-4 px-4 py-4">
          <SkelLines lines={2} />
          <Skel className="h-9 w-40" />
        </div>
      </SkelModule>
    </SkelPage>
  );
}

const ROUTE_TITLES: Record<string, string> = { '/profile': 'Your profile', '/messages': 'Messages', '/search': 'Search', '/gateway': 'Gateway' };

/**
 * The loading state for the page being opened, chosen by its path and by what is known about where its data
 * comes from. Paired browsers read the gateway; an account with no gateway, or only a copy of one, reads website
 * jobs from our server. A page that only a gateway can fill shows the Connect screen's shape to a browser that is
 * not paired. Used by the route's loading file, the signed-in layout's Suspense, the gateway gate and each page's
 * own wait for its queries, so every wait for one page looks the same.
 */
export function RouteSkeleton() {
  const pathname = usePathname();
  const source = useDataSource();
  const paired = usePaired();
  const shape: Shape = source === 'gateway' || (source === 'unknown' && paired) ? 'gateway' : onOurServer(source) || source === 'unknown' ? 'website' : 'gateway';
  const gatewayOnly = ROUTE_TITLES[pathname];
  if (gatewayOnly && shape === 'website') return <ConnectSkeleton title={gatewayOnly} />;
  switch (pathname) {
    case '/jobs':
      return <JobsSkeleton shape={shape} />;
    case '/agent':
      return <AgentSkeleton shape={shape} />;
    case '/sources':
      return <SourcesSkeleton shape={shape} />;
    case '/gateway':
      return <GatewaySkeleton />;
    case '/profile':
      return <ProfileSkeleton />;
    case '/messages':
      return <MessagesSkeleton />;
    case '/search':
      return <SearchSkeleton />;
    default:
      return <HomeSkeleton shape={shape} />;
  }
}

