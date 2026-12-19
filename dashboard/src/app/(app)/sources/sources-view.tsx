'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Eye, Globe, Lock, Mail, MessageSquare, MessageSquareOff, ShieldCheck, Smartphone } from 'lucide-react';
import { BackToTop } from '@/components/back-to-top';
import { onOurServer, useDataSource, useJobsApi } from '@/components/data-source';
import { LoadFailed } from '@/components/load-failed';
import { Module } from '@/components/module';
import { MoreWithApp } from '@/components/more-with-app';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { SourceIcon, SourceTag } from '@/components/source-icon';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { SourcePicture } from '@/components/source-picture';
import { TabRow } from '@/components/tab-row';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { emailServiceOf } from '@/lib/email-service';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import type { Chat, EmailInbox, Health, JobSite } from '@/schemas/gateway.schema';
import { AddSourcePanel } from './add-source-panel';
import { ChatAppSwitch } from './chat-app-switch';
import { ChatWatchButton } from './chat-watch-button';
import { KIND_WORDS, platformOf, ROW, UnwatchedChatRow } from './chat-rows';
import { EmailInboxControls } from './email-inbox-controls';
import { EmailInboxForm } from './email-inbox-form';
import { InstructionsLink } from './instructions-link';
import { JobSiteForm } from './job-site-form';
import { SiteRow } from './site-row';
import { TabFromHash } from './tab-from-hash';

export type TabKey = 'chats' | 'sites' | 'inboxes';

/** Each kind of source's icon on its tab: the same marks the mockup and the source labels use for websites and emails. */
const TAB_ICONS: Record<TabKey, typeof Globe> = { chats: MessageSquare, sites: Globe, inboxes: Mail };
const tabIcon = (key: TabKey) => {
  const Icon = TAB_ICONS[key];
  return <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />;
};

const ROLE_LABELS: Record<string, string> = { job_source: 'Job posts', self: 'Forwards and notes' };

/** Alphabetical, ignoring capitals and accents, with numbers in number order ("Group 2" before "Group 10"). */
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

/** Most urgent first, so a long list of sites starts with what needs doing. */
const SWEEP_ORDER: Record<string, number> = { needs_you: 0, overdue: 1, never: 2, due: 3, scheduled: 4, paused: 5 };
/** The same three states the red count on the Sources nav tab counts, so the two numbers agree. */
const NEEDS_ATTENTION = new Set(['needs_you', 'overdue', 'never']);
/** Filter tabs appear once the list is long enough to need them. */
const SITE_FILTER_FROM = 6;

/** Unwatched chats per page. */
const CHATS_PER_PAGE = 25;
/** Watched chats per page (Tolu, 10 Dec 2026). */
const WATCHED_PER_PAGE = 10;

/** Where Previous and More land: the first chat you are not watching, not the top of the page. */
const NOT_WATCHING_ID = 'not-watching';

/** Rows in the page shell: 12 by 16 px, a soft rule between them. */

/**
 * The inbox list is a table only when its own area (a size container) is at least 64 rem wide: that is
 * what an address, its senders, a date and three buttons need side by side. Narrower, each row stacks as
 * a block (name, labelled detail, last checked, controls), so nothing sits off screen and it never scrolls
 * sideways. Its box is relative so the screen-reader-only labels inside cannot widen the page.
 */
const STACK = {
  table: 'w-full border-collapse text-[0.8125rem] @max-5xl:block @5xl:table-fixed',
  body: '@max-5xl:block',
  row: 'border-b border-line-soft align-top @max-5xl:block @max-5xl:px-4 @max-5xl:py-3',
  cell: 'px-4 py-3 @max-5xl:block @max-5xl:px-0 @max-5xl:py-1',
} as const;

/**
 * The job sites list (Compact B, Tolu, 10 Dec 2026): one short row per site (SiteRow), so a long list stays
 * short. From 56 rem of list width it is a table with fixed columns, Site | Sweep | Every | Last sweep |
 * actions, so the buttons line up down the list; below that each site is two lines.
 */
const SITE_TABLE = {
  table: 'w-full border-collapse text-[0.8125rem] @max-4xl:block @4xl:table-fixed',
  body: '@max-4xl:block',
  /** Column widths: Sweep fits its longest one-line state, the actions fit Sweep now (96 px) and More (32 px). */
  cols: ['', 'w-[16.5rem]', 'w-[5.5rem]', 'w-[7.5rem]', 'w-[10rem]'],
} as const;

/** The column's name over a stacked cell; the table head says it once the list is a table. */
function CellLabel({ children }: { children: string }) {
  return <span className="block text-xs text-muted @5xl:hidden">{children}</span>;
}

/** The address of a tab, keeping the chat search and app filter so coming back to Chats finds them. */
function tabHref(tab: TabKey, keep: { q?: string | undefined; app?: string | undefined }): string {
  const params = new URLSearchParams();
  if (tab !== 'chats') params.set('tab', tab);
  if (keep.q) params.set('q', keep.q);
  if (keep.app) params.set('app', keep.app);
  const text = params.toString();
  return text ? `/sources?${text}` : '/sources';
}

/**
 * What waits on the owner under a source's row, in red words with the 4 px red bar of the Needs you
 * bar (DESIGN.md, The Countable Red Rule): a site that asked for a sign-in, an inbox that fails.
 */
function RowAlert({ title, tone = 'red', children }: { title: string; tone?: 'red' | 'ink'; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-[0.8125rem]">
      <span aria-hidden className={cn('mt-0.5 h-3.5 w-1 shrink-0', tone === 'red' ? 'bg-red' : 'bg-ink')} />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className={cn('font-bold', tone === 'red' && 'text-red')}>{title}</span> {children}
      </span>
    </p>
  );
}

/** Where the page is, parsed from its address on the server (page.tsx). */
export interface SourcesAddress {
  /** The tab named in the address; Chats when absent. */
  tab: TabKey | undefined;
  q: string | undefined;
  apps: ('whatsapp' | 'telegram')[];
  page: number;
  watching: number;
  groupsFrom: string | undefined;
  channelsFrom: string | undefined;
  sites: 'attention' | 'paused' | undefined;
}

/** Those that need you first, then the next due. */
const inSweepOrder = (sites: JobSite[]): JobSite[] =>
  [...sites].sort(
    (a, b) =>
      (SWEEP_ORDER[a.sweep.state] ?? 9) - (SWEEP_ORDER[b.sweep.state] ?? 9) ||
      (a.sweep.nextDueAt ?? '').localeCompare(b.sweep.nextDueAt ?? '') ||
      byName(a.name, b.name),
  );

/** The Sources page: every kind of source on a gateway, job websites only when they come from our server. */
export function SourcesView({ address }: { address: SourcesAddress }) {
  return onOurServer(useDataSource()) ? <HostedSources filter={address.sites} /> : <GatewaySources address={address} />;
}

/** Job websites, kept on our server; chats and alert emails need the app, or are on it already. */
function HostedSources({ filter }: { filter: SourcesAddress['sites'] }) {
  const api = useJobsApi();
  const copy = useDataSource() === 'copy';
  const sitesQuery = useQuery({ queryKey: gatewayKeys.jobSites(), queryFn: () => api.jobSites() });
  if (sitesQuery.isError) return <LoadFailed error={sitesQuery.error} onRetry={() => sitesQuery.refetch()} />;
  if (!sitesQuery.data) return <SourcesLoading />;
  const sites = inSweepOrder(sitesQuery.data.items);
  return (
    <div className="page-shell flex flex-col">
      <PageHeader title="Where your jobs come from">
        {copy
          ? 'The job websites your gateway looks after. What you change here reaches it within the hour. Chats and alert emails are set on its own computer.'
          : 'Add the job boards and search pages you use. Your agent searches them every day.'}
      </PageHeader>
      <ScrollToHash />
      <SitesTab allSites={sites} filter={sites.length >= SITE_FILTER_FROM ? filter : undefined} keep={{}} hosted={!copy} />
      {copy ? null : <MoreWithApp />}
    </div>
  );
}

/** Read from the gateway in the browser (H4). */
function GatewaySources({ address: parsed }: { address: SourcesAddress }) {
  const tab: TabKey = parsed.tab ?? 'chats';
  const { q, apps } = parsed;
  const app = apps.length === 1 ? apps[0] : undefined;

  // The tab counts need the watched chats, the sites and the inboxes on every tab; the rest only on its own.
  const sitesQuery = useQuery({ queryKey: gatewayKeys.jobSites(), queryFn: () => browserGateway.jobSites() });
  const watchedQuery = useQuery({ queryKey: gatewayKeys.watchedChats(), queryFn: () => browserGateway.watchedChats() });
  // A gateway started before inboxes existed has no such route: say so on its tab instead of failing the page.
  const inboxesQuery = useQuery({ queryKey: gatewayKeys.emailInboxes(), queryFn: () => browserGateway.emailInboxes().catch(() => null) });
  const failed = sitesQuery.isError ? sitesQuery.error : watchedQuery.isError ? watchedQuery.error : null;
  if (failed) return <LoadFailed error={failed} onRetry={() => Promise.all([sitesQuery.refetch(), watchedQuery.refetch()])} />;
  const sites = sitesQuery.data;
  const watched = watchedQuery.data;
  if (!sites || !watched || inboxesQuery.isPending) return <SourcesLoading />;
  const inboxes = inboxesQuery.data ?? null;

  const allSites = inSweepOrder(sites.items);
  const sitesNeedingYou = allSites.filter((site) => NEEDS_ATTENTION.has(site.sweep.state)).length;
  const inboxesFailing = inboxes?.items.filter((inbox) => inbox.enabled && inbox.lastError !== null).length ?? 0;

  const tabs = [
    { key: 'chats', label: 'Chats', short: 'Chats', count: watched.items.length },
    { key: 'sites', label: 'Job websites', short: 'Websites', count: allSites.length, needsYou: sitesNeedingYou },
    { key: 'inboxes', label: 'Job alert emails', short: 'Alert emails', count: inboxes?.items.length, needsYou: inboxesFailing },
  ] as const;

  return (
    <div className="page-shell flex flex-col">
      <PageHeader title="Where your jobs come from" id="sources-title">
        Choose the chats, websites and alert emails the gateway reads. Anything you don&apos;t choose is ignored, and no new messages from it are saved.
      </PageHeader>
      <BackToTop headingId="sources-title" />
      <TabFromHash hasTab={parsed.tab !== undefined} />
      {/* Links to a section or a form (#add-site, #not-watching) land on it once the tab has streamed in. */}
      <ScrollToHash changeKey={tab} />

      {/* One joined strip like the other source pickers, each tab with its icon (the mockup's), so the kind of
          source is known at a glance (Tolu, 11 Dec 2026). */}
      <TabRow
        label="Kinds of source"
        joined
        tabs={tabs.map((entry) => ({
          key: entry.key,
          href: tabHref(entry.key, { q, app }),
          icon: tabIcon(entry.key),
          current: tab === entry.key,
          // Phones: shorter words, and "N needs you" on a second line inside its tab, so the three tabs
          // still share one row at 320 px with every word kept. From 640 px all of it is on one line.
          label: (
            <>
              <span className="sm:hidden">{entry.short}</span>
              <span className="hidden sm:inline">{entry.label}</span>
              {entry.count !== undefined ? <span className="num"> {entry.count}</span> : null}
              {'needsYou' in entry && entry.needsYou !== undefined && entry.needsYou > 0 ? (
                <span className="filter-tab-alert num block sm:inline">
                  <span className="hidden sm:inline"> · </span>
                  {entry.needsYou} needs you
                </span>
              ) : null}
            </>
          ),
        }))}
      />

      {tab === 'chats' ? <ChatsTab watched={watched.items} q={q} app={app} apps={apps} page={parsed.page} watchingPage={parsed.watching} from={{ groups: parsed.groupsFrom, channels: parsed.channelsFrom }} /> : null}
      {tab === 'sites' ? <SitesTab allSites={allSites} filter={allSites.length >= SITE_FILTER_FROM ? parsed.sites : undefined} keep={{ q, app }} /> : null}
      {tab === 'inboxes' ? <InboxesTab inboxes={inboxes} /> : null}
    </div>
  );
}

/** "14 jobs this week", "2 jobs · 1 lead this week", or "No jobs this week". */
function weekWords(week: Chat['week']): string {
  const parts = [
    week.jobs > 0 ? `${String(week.jobs)} ${week.jobs === 1 ? 'job' : 'jobs'}` : null,
    week.leads > 0 ? `${String(week.leads)} ${week.leads === 1 ? 'lead' : 'leads'}` : null,
  ].filter(Boolean);
  return parts.length === 0 ? 'No jobs this week' : `${parts.join(' · ')} this week`;
}

function ChatsTab({
  watched,
  q,
  app,
  apps,
  page,
  watchingPage,
  from,
}: {
  watched: Chat[];
  q: string | undefined;
  app: string | undefined;
  apps: ('whatsapp' | 'telegram')[];
  page: number;
  watchingPage: number;
  from: Batch;
}) {
  // Your own two chats (second number, Saved Messages) stay first; every other watched group, channel and
  // chat follows in alphabetical order across both apps, so a newly watched one lands in its place.
  const watchedChats = [...watched].sort(
    (a, b) =>
      Number(b.role === 'self') - Number(a.role === 'self') ||
      (a.role === 'self' ? a.platform.localeCompare(b.platform) : byName(a.name ?? 'Unnamed group', b.name ?? 'Unnamed group')),
  );

  // After unwatching, an address can name a page past the end: show the last one instead.
  const watchingPages = Math.max(1, Math.ceil(watchedChats.length / WATCHED_PER_PAGE));
  const watchingAt = Math.min(watchingPage, watchingPages);
  const watchingPageHref = (to: number) => chatsHref({ q, app, page, watching: to, from }, 'chats');

  return (
    // Below 1024 px the two columns dissolve into one (display: contents) and order puts Good to know and
    // Chat apps after Suggested, before the long All chats list, instead of under every chat on the page.
    // Watching shows as soon as the watched list is in; the chats to choose from (every page of groups and
    // channels) and the chat apps' state stream in behind their own loading boxes, so a slow or failing list
    // never holds back Stop watching.
    <div className="grid grid-cols-1 items-start gap-[inherit] lg:grid-cols-12">
      <div className="contents lg:col-span-8 lg:flex lg:min-w-0 lg:flex-col lg:gap-[inherit]">
        <Module id="chats" title={`Watching (${String(watchedChats.length)})`} className="order-1 scroll-mt-4 lg:order-none">
          {watchedChats.length === 0 ? (
            <p className="px-4 py-3 text-[0.8125rem] text-muted">Not watching any chat yet. Watch a group or channel below and its job posts appear on Jobs from then on.</p>
          ) : (
            <ul>
              {watchedChats.slice((watchingAt - 1) * WATCHED_PER_PAGE, watchingAt * WATCHED_PER_PAGE).map((chat) => (
                <WatchedChatRow key={chat.id} chat={chat} />
              ))}
            </ul>
          )}
          <ScrollToHash id="chats" changeKey={String(watchingAt)} />
          <Pager
            label="Watched chat pages"
            backLabel="Previous"
            forwardLabel="More"
            keepScroll
            page={watchingAt}
            newerHref={watchingAt > 1 ? watchingPageHref(watchingAt - 1) : null}
            olderHref={watchingAt < watchingPages ? watchingPageHref(watchingAt + 1) : null}
          />
        </Module>

        <ChatChoices watchedIds={watched.map((chat) => chat.id)} q={q} app={app} apps={apps} page={page} watchingAt={watchingAt} from={from} />
      </div>

      {/* Tablets: the two boxes side by side; laptops: the right-hand column. */}
      <div className="order-3 grid min-w-0 grid-cols-1 items-start gap-[inherit] sm:grid-cols-2 lg:order-none lg:col-span-4 lg:flex lg:flex-col lg:items-stretch">
        <Module title="Good to know">
          <ul className="flex flex-col gap-3 px-4 py-3 text-[0.8125rem]">
            <GoodToKnow icon={Eye}>
              Only watched chats are saved: new messages in every other chat are dropped. Stop watching a chat and the messages already saved from it are hidden from you and your agent, but kept until they are purged.
            </GoodToKnow>
            <GoodToKnow icon={MessageSquareOff}>Watching starts now: earlier WhatsApp posts are not fetched.</GoodToKnow>
            <GoodToKnow icon={Lock}>
              Messages, flyers and voice notes are stored, read and transcribed on this computer. Your agent can read them through the gateway, so an agent that runs online sends what it reads to its service.
            </GoodToKnow>
            <GoodToKnow icon={Smartphone}>
              Your WhatsApp second number and your Telegram Saved Messages are always watched, as your forwards and notes. <strong>Use a second WhatsApp number if you can.</strong> The connection is unofficial, and WhatsApp may restrict the number.
            </GoodToKnow>
            <GoodToKnow icon={ShieldCheck}>Only you choose which chats are watched and what your agent&apos;s instructions say. Agents cannot change either.</GoodToKnow>
          </ul>
        </Module>
        <ChatAppsStatus />
      </div>
    </div>
  );
}

/** A module's head over a short muted line, while its data streams in. */
function LoadingModule({ title, className }: { title: string; className?: string }) {
  return (
    <Module title={title} className={className}>
      <p aria-busy="true" className="px-4 py-3 text-[0.8125rem] text-muted">
        Loading…
      </p>
    </Module>
  );
}

/** Which batch of All chats is shown: where groups and channels start (see groupsFrom in paramsSchema). */
interface Batch {
  groups?: string | undefined;
  channels?: string | undefined;
}

/** Marks a list that had no more chats, so the next batch leaves it out instead of starting it again. */
const BATCH_END = 'end';

/** Each chat list has its own page in the address; moving one keeps the other where it was. */
function chatsHref(at: { q: string | undefined; app: string | undefined; page: number; watching: number; from?: Batch }, hash: string): string {
  const params = new URLSearchParams();
  if (at.q) params.set('q', at.q);
  if (at.app) params.set('app', at.app);
  if (at.page > 1) params.set('page', String(at.page));
  if (at.watching > 1) params.set('watching', String(at.watching));
  if (at.from?.groups) params.set('groupsFrom', at.from.groups);
  if (at.from?.channels) params.set('channelsFrom', at.from.channels);
  const text = params.toString();
  return `${text ? `/sources?${text}` : '/sources'}#${hash}`;
}

/**
 * Suggested and All chats: the chats you can start watching. A chat that the watched list (read a moment
 * earlier) shows in Watching is left out of both, so no chat offers Stop watching and Watch for jobs at once.
 */
function ChatChoices({
  watchedIds,
  q,
  app,
  apps,
  page,
  watchingAt,
  from,
}: {
  watchedIds: string[];
  q: string | undefined;
  app: string | undefined;
  apps: ('whatsapp' | 'telegram')[];
  page: number;
  watchingAt: number;
  from: Batch;
}) {
  const chatFilter = { ...(q ? { q } : {}), ...(app ? { platform: app } : {}) };
  const noMore = { items: [] as Chat[], nextCursor: null, truncated: false };
  // These lists can fail on their own (they load every page); All chats then says what went wrong.
  // Past the first batch a list starts at its saved cursor, or is left out once it had no more.
  const groupsFrom = from.groups ? { from: from.groups } : {};
  const channelsFrom = from.channels ? { from: from.channels } : {};
  const groupsQuery = useQuery({
    queryKey: gatewayKeys.chatList({ type: 'group', all: true, ...chatFilter, ...groupsFrom }),
    queryFn: () => (from.groups === BATCH_END ? noMore : browserGateway.groupChats({ ...chatFilter, ...groupsFrom }).catch(() => null)),
  });
  const channelsQuery = useQuery({
    queryKey: gatewayKeys.chatList({ type: 'channel', all: true, ...chatFilter, ...channelsFrom }),
    queryFn: () => (from.channels === BATCH_END ? noMore : browserGateway.channelChats({ ...chatFilter, ...channelsFrom }).catch(() => null)),
  });
  // A gateway older than the suggested filter: the block is simply not shown.
  const suggestedQuery = useQuery({
    queryKey: gatewayKeys.suggestedChats(app),
    queryFn: () => browserGateway.suggestedChats(app ? { platform: app } : {}).catch(() => null),
  });
  if (groupsQuery.isPending || channelsQuery.isPending || suggestedQuery.isPending) return <LoadingModule title="All chats" className="order-4 lg:order-none" />;
  const groups = groupsQuery.data ?? null;
  const channels = channelsQuery.data ?? null;
  const suggested = suggestedQuery.data ?? null;
  const inWatching = new Set(watchedIds);
  // WhatsApp channels cannot be read, so only Telegram channels are offered.
  const offered = (chat: Chat) => (chat.type !== 'channel' || chat.platform === 'telegram') && !chat.monitored && !inWatching.has(chat.id);
  const listFailed = groups === null || channels === null;
  const truncated = Boolean(groups?.truncated || channels?.truncated);
  const otherChats = [...(groups?.items ?? []), ...(channels?.items ?? [])]
    .filter(offered)
    .sort((a, b) => a.platform.localeCompare(b.platform) || byName(a.name ?? '', b.name ?? ''));
  const suggestedChats = (suggested?.items ?? []).filter(offered).sort((a, b) => byName(a.name ?? '', b.name ?? ''));
  // Watching a chat from the last page can leave fewer pages than the address names: show the last one.
  const pages = Math.max(1, Math.ceil(otherChats.length / CHATS_PER_PAGE));
  const pageAt = Math.min(page, pages);
  const chatPageHref = (to: number) => chatsHref({ q, app, page: to, watching: watchingAt, from }, NOT_WATCHING_ID);
  const laterBatch = Boolean(from.groups || from.channels);
  // The next batch goes on where each list stopped; a list that had no more is marked done. While either
  // list failed to load there is no next batch: the failed one would be marked done and never come back.
  const canAdvance = truncated && !listFailed;
  const nextBatch: Batch = {
    groups: groups?.truncated && groups.nextCursor ? groups.nextCursor : BATCH_END,
    channels: channels?.truncated && channels.nextCursor ? channels.nextCursor : BATCH_END,
  };

  return (
    <>
        {suggestedChats.length > 0 ? (
          <Module title={`Suggested (${String(suggestedChats.length)})`} className="order-2 lg:order-none">
            <p className="border-b border-line-soft px-4 py-2 text-xs text-muted">Chats you are not watching whose names mention jobs, hiring or talent.</p>
            <ul>
              {suggestedChats.map((chat) => (
                <UnwatchedChatRow key={chat.id} chat={chat} />
              ))}
            </ul>
          </Module>
        ) : null}

        <Module title={listFailed ? 'All chats' : `All chats (${String(otherChats.length)})`} className="order-4 lg:order-none">
          <form action="/sources" role="search" className="flex flex-wrap items-end gap-2 border-b border-line-soft px-4 py-3">
            {/* Keeps the Watching list on its page; All chats starts again at its first page of results. */}
            {watchingAt > 1 ? <input type="hidden" name="watching" value={watchingAt} /> : null}
            <div className="min-w-48 flex-1">
              <Label htmlFor="chat-q" className="text-xs">
                Find a chat
              </Label>
              <Input id="chat-q" name="q" type="search" defaultValue={q ?? ''} placeholder="Group or channel name" className="mt-1" />
            </div>
            <div className="min-w-56">
              <span className="text-xs font-bold">Apps</span>
              <div className="mt-1">
                <SourceMultiSelect options={['whatsapp', 'telegram']} selected={apps} name="app" mode="form" />
              </div>
            </div>
            <Button type="submit">Filter</Button>
          </form>
          {truncated || laterBatch ? (
            <p className="flex flex-wrap gap-x-3 gap-y-1 border-b border-line-soft px-4 py-2 text-xs text-muted">
              <span>
                {canAdvance ? `There are more chats than these ${String(otherChats.length)}. Find one by name, choose one app, or show the next ones.` : truncated ? `There are more chats than these ${String(otherChats.length)}; reload the page to load the rest.` : 'These are the last chats of the list.'}
              </span>
              {canAdvance ? (
                <Link href={chatsHref({ q, app, page: 1, watching: watchingAt, from: nextBatch }, NOT_WATCHING_ID)} className="font-bold text-ink underline underline-offset-2">
                  Show the next chats
                </Link>
              ) : null}
              {laterBatch ? (
                <Link href={chatsHref({ q, app, page: 1, watching: watchingAt }, NOT_WATCHING_ID)} className="text-ink underline underline-offset-2">
                  Back to the first chats
                </Link>
              ) : null}
            </p>
          ) : null}
          {listFailed ? (
            <p role="alert" className="px-4 py-3 text-[0.8125rem] text-red">
              Could not load the chats to choose from. Reload the page to try again; the chats you watch above are not affected.
            </p>
          ) : otherChats.length === 0 ? (
            <p className="px-4 py-3 text-[0.8125rem] text-muted">
              {q || app ? 'No chat you are not watching matches that. Try another name or both apps.' : 'No other chats yet. Groups and channels appear here once the gateway has connected.'}
            </p>
          ) : (
            <ul>
              {otherChats.slice((pageAt - 1) * CHATS_PER_PAGE, pageAt * CHATS_PER_PAGE).map((chat, index) => (
                <UnwatchedChatRow key={chat.id} chat={chat} id={index === 0 ? NOT_WATCHING_ID : undefined} />
              ))}
            </ul>
          )}
          <ScrollToHash id={NOT_WATCHING_ID} changeKey={`${String(pageAt)}-${q ?? ''}-${app ?? ''}`} />
          <Pager
            label="Chat pages"
            backLabel="Previous"
            forwardLabel="More"
            keepScroll
            page={pageAt}
            newerHref={pageAt > 1 ? chatPageHref(pageAt - 1) : null}
            olderHref={pageAt < pages ? chatPageHref(pageAt + 1) : null}
          />
        </Module>
    </>
  );
}

/** WhatsApp's and Telegram's state, read on its own so a slow health check never holds back the chats. */
function ChatAppsStatus() {
  const health = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => browserGateway.health().catch(() => null) });
  if (health.isPending) return <LoadingModule title="Chat apps" />;
  return <ChatAppsBox health={health.data ?? null} />;
}

function GoodToKnow({ icon: Icon, children }: { icon: typeof Eye; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" strokeWidth={1.5} />
      <span>{children}</span>
    </li>
  );
}

/** Each chat app's line in the Chat apps module. */
function ChatAppRow({ app, name, health }: { app: 'whatsapp' | 'telegram'; name: string; health: Health }) {
  const state = health[app];
  const pausedAt = health.pausedAt[app];
  const watching = health.watching[app];
  const chats = `watching ${String(watching)} ${watching === 1 ? 'chat' : 'chats'}`;
  // A switch only where there is something to pause or resume: not when it is turned off in .env,
  // unlinked, or (Telegram) never logged in.
  const switchable = state === 'open' || state === 'paused' || (app === 'whatsapp' && (state === 'connecting' || state === 'starting' || state === 'closed'));
  return (
    <li className="flex flex-wrap items-center gap-x-3 border-b border-line-soft px-4 py-1.5 last:border-b-0">
      <SourceIcon platform={app} decorative className="size-4 shrink-0" />
      <div className="min-w-0 flex-1 py-1.5">
        <p className="font-bold">{name}</p>
        <p className="text-xs text-muted">
          {state === 'open' ? (
            <>On <span className="num">· {chats}</span></>
          ) : state === 'paused' ? (
            <>Paused {pausedAt ? <TimeAgo iso={pausedAt} /> : null} · not reading new messages</>
          ) : state === 'off' ? (
            app === 'whatsapp' ? 'Off in .env (WHATSAPP_ENABLED=false)' : 'Not connected'
          ) : state === 'logged_out' ? (
            <span className="text-red">Unlinked: restart the gateway and scan a new code</span>
          ) : (
            'Connecting…'
          )}
        </p>
        {app === 'whatsapp' && state === 'paused' ? (
          <p className="mt-1 text-xs">Turn it on again within about two weeks: WhatsApp may unlink a device that stays offline longer.</p>
        ) : null}
      </div>
      {switchable ? (
        <ChatAppSwitch app={app} name={name} on={state !== 'paused'} />
      ) : app === 'telegram' && state === 'off' ? (
        <Button asChild>
          <Link href="/gateway#setup-telegram">Connect Telegram</Link>
        </Button>
      ) : null}
    </li>
  );
}

/**
 * Reading WhatsApp and Telegram, each with a switch (Tolu, 11 Dec 2026). Off pauses the app: it stays
 * linked, nothing new is read, and turning it on fetches what arrived meanwhile.
 */
function ChatAppsBox({ health }: { health: Health | null }) {
  return (
    <Module id="chat-apps" title="Chat apps" className="scroll-mt-4">
      {health === null ? (
        <p className="px-4 py-3 text-[0.8125rem]">
          <span className="font-bold">Status unknown</span>
          <span className="text-muted"> · The gateway did not answer. Reload the page to try again.</span>
        </p>
      ) : (
        <>
          <ul className="text-[0.8125rem]">
            <ChatAppRow app="whatsapp" name="WhatsApp" health={health} />
            <ChatAppRow app="telegram" name="Telegram" health={health} />
          </ul>
          <p className="border-t border-line-soft px-4 py-2.5 text-xs text-muted">Off pauses reading but keeps the app linked. Turn it on and it catches up on what arrived meanwhile.</p>
        </>
      )}
      <ScrollToHash id="chat-apps" />
    </Module>
  );
}

/** A watched chat: its picture, name, kind and role, its own instructions, this week's jobs and Stop watching. */
function WatchedChatRow({ chat }: { chat: Chat }) {
  const self = chat.role === 'self';
  const name = self && chat.platform !== 'telegram' ? 'Your second number' : (chat.name ?? 'Unnamed group');
  const waiting = chat.messageCount === 0 && chat.role === 'job_source';
  return (
    <li className={ROW}>
      <SourcePicture platform={platformOf(chat.platform)} chat={chat} />
      {/* basis-0 on phones keeps the name beside its picture; from 640 px it needs 14 rem before the counts wrap under it. */}
      <div className="min-w-0 flex-1 basis-0 sm:basis-56">
        <p className="font-bold [overflow-wrap:anywhere]">{name}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
          <SourceTag platform={platformOf(chat.platform)} kind={KIND_WORDS[chat.type] ?? chat.type} />
          <span>· {chat.role ? (ROLE_LABELS[chat.role] ?? chat.role) : 'Messages'}</span>
        </p>
        {/* Its own line, as on job sites and inboxes, so the meta line above never wraps around it. */}
        <p className="text-xs">
          <InstructionsLink forValue={`chat:${chat.id}`} instructions={chat.instructions} sendPolicy={chat.sendPolicy} name={name} />
        </p>
      </div>
      {/*
        Phones: a line of its own under the name (indented past the 32 px picture and its 12 px gap), the counts
        at the left and the button at the right. From 640 px it sits at the right end of the row.
      */}
      <div className="flex w-full items-center justify-between gap-3 pl-11 sm:ml-auto sm:w-auto sm:justify-end sm:pl-0">
        {waiting ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="text-xs text-muted underline decoration-dotted underline-offset-2">
                Waiting for its first message
                <span className="sr-only">: WhatsApp only lets the gateway fetch older posts once the group has a new one.</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>WhatsApp only lets the gateway fetch older posts once the group has a new one, so a quiet group fills in after its next post.</TooltipContent>
          </Tooltip>
        ) : (
          // Phones may wrap the counts onto two lines, so the button beside them stays on the row.
          <span className="num min-w-0 text-[0.8125rem] sm:whitespace-nowrap">
            {/* Phones have room for this week's count and the button only; the message count joins from 640 px. */}
            <span className="hidden text-muted sm:inline">
              {chat.messageCount} {chat.messageCount === 1 ? 'message' : 'messages'} ·{' '}
            </span>
            <span className={chat.week.jobs + chat.week.leads > 0 ? '' : 'text-muted'}>{weekWords(chat.week)}</span>
          </span>
        )}
        {self ? <span className="text-xs whitespace-nowrap text-muted">Always watched</span> : <ChatWatchButton id={chat.id} name={name} watched />}
      </div>
    </li>
  );
}

function SitesTab({
  allSites,
  filter,
  keep,
  hosted = false,
}: {
  allSites: JobSite[];
  filter: 'attention' | 'paused' | undefined;
  /** The chat search and app filter, carried along so going back to Chats still finds them. */
  keep: { q?: string | undefined; app?: string | undefined };
  hosted?: boolean;
}) {
  const source = useDataSource();
  const counts = {
    all: allSites.length,
    attention: allSites.filter((site) => NEEDS_ATTENTION.has(site.sweep.state)).length,
    paused: allSites.filter((site) => site.sweep.state === 'paused').length,
  };
  const siteList = allSites.filter((site) => (filter === 'attention' ? NEEDS_ATTENTION.has(site.sweep.state) : filter === 'paused' ? site.sweep.state === 'paused' : true));
  const filterHref = (value: 'attention' | 'paused' | undefined) => {
    const href = tabHref('sites', keep);
    return value ? `${href}&sites=${value}` : href;
  };

  return (
    <Module id="job-sites" title={`Your job websites (${String(allSites.length)})`} className="scroll-mt-4">
      <AddSourcePanel id="add-site" label="Add a website" defaultOpen={allSites.length === 0} summary={<SweepSummaryLine sites={allSites} />}>
        <JobSiteForm />
      </AddSourcePanel>
      {allSites.length >= SITE_FILTER_FROM ? (
        <TabRow
          label="Filter job sites"
          joined
          scroll={false}
          className="px-4 pt-3"
          tabs={(
            [
              [undefined, 'All', counts.all],
              ['attention', 'Need attention', counts.attention],
              ['paused', 'Paused', counts.paused],
            ] as const
          ).map(([value, text, count]) => ({ key: text, href: filterHref(value), current: filter === value, label: text, count }))}
        />
      ) : null}
      {allSites.length === 0 ? (
        <p className="px-4 py-3 text-[0.8125rem] text-muted">No job sites yet. Paste one above. The gateway reads it itself where the site has a jobs feed; otherwise your agent searches it.</p>
      ) : (
        <div className="@container relative">
          {/* Its own breakpoint (56 rem of list width): a table from laptop width up, two lines a site below it. */}
          <table className={SITE_TABLE.table}>
            <colgroup className="@max-4xl:hidden">
              {SITE_TABLE.cols.map((width, index) => (
                <col key={index} className={width || undefined} />
              ))}
            </colgroup>
            <thead className="@max-4xl:hidden">
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="py-2 pr-2 pl-4 font-bold">Site</th>
                <th scope="col" className="px-2 py-2 font-bold">Sweep</th>
                <th scope="col" className="px-2 py-2 font-bold">Every</th>
                <th scope="col" className="px-2 py-2 font-bold">Last sweep</th>
                <th scope="col" className="py-2 pr-4 pl-2 font-bold">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={SITE_TABLE.body}>
              {siteList.map((site) => (
                <SiteRow
                  key={site.id}
                  site={site}
                  alert={
                    site.sweep.state === 'needs_you' ? (
                      <RowAlert title="Needs you:">{site.lastCheckNote ?? `Your agent could not search this site. It may need you to sign in to it in your browser; then press ${hosted ? 'Sweep next' : 'Sweep now'}.`}</RowAlert>
                    ) : site.handedBack ? (
                      // Black, not red (Tolu, 19 Dec 2026): nothing is missed, the agent sweeps it, but the owner sees why.
                      <RowAlert title="Handed back:" tone="ink">
                        {site.collectNote ?? 'The gateway could not read this site.'} Your agent sweeps it this round
                        {site.collectedAt ? (
                          <>
                            {' '}
                            (<TimeAgo iso={site.collectedAt} />)
                          </>
                        ) : null}
                        ; the gateway tries again next round.
                      </RowAlert>
                    ) : null
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-line-soft px-4 py-3 text-xs text-muted">
        Your agent sweeps each site that is on, as often as you set, and reports the jobs it finds here.{' '}
        {source === 'gateway' && allSites.some((site) => site.gatewayHelp !== null)
          ? 'Where a site allows it, the gateway helps: it reads the site\u2019s jobs feed or pages and wakes your agent only for new listings. To keep the gateway off a site, choose Your agent only under its More menu, in Who reads it. '
          : ''}
        {hosted
          ? 'It runs once a day, or twice while a site is set to every 12 hours; a site its run missed turns red.'
          : 'When a sweep falls due the gateway wakes your agent; a site it has not swept within an hour turns red.'}{' '}
        It does not create accounts or get past CAPTCHAs: if a site needs you to sign in, the site shows Needs you.
      </p>
    </Module>
  );
}

function InboxesTab({ inboxes }: { inboxes: { items: EmailInbox[]; defaultSenders: string[] } | null }) {
  if (!inboxes) {
    return (
      <Module id="alert-inboxes" title="Your job alert inboxes" className="scroll-mt-4">
        <p className="px-4 py-3 text-[0.8125rem] text-red">Could not load inboxes. Restart the gateway so it has this feature, then reload this page.</p>
      </Module>
    );
  }
  return (
    <Module id="alert-inboxes" title={`Your job alert inboxes (${String(inboxes.items.length)})`} className="scroll-mt-4">
      <AddSourcePanel id="add-inbox" label="Add an inbox" defaultOpen={inboxes.items.length === 0}>
        <EmailInboxForm defaultSenders={inboxes.defaultSenders} />
      </AddSourcePanel>
      {inboxes.items.length === 0 ? (
        <p className="px-4 py-3 text-[0.8125rem] text-muted">No inboxes yet. Add the one your job alerts arrive in, and add more if alerts go to several addresses.</p>
      ) : (
        <div className="@container relative">
          <table className={STACK.table}>
            <colgroup className="@max-5xl:hidden">
              <col />
              <col />
              <col className="w-36" />
              <col className="w-[22rem]" />
            </colgroup>
            <thead className="@max-5xl:hidden">
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="px-4 py-2 font-bold">Inbox</th>
                <th scope="col" className="px-4 py-2 font-bold">Reads mail from</th>
                <th scope="col" className="px-4 py-2 font-bold">Last checked</th>
                <th scope="col" className="px-4 py-2 font-bold">
                  <span className="sr-only">Controls</span>
                </th>
              </tr>
            </thead>
            <tbody className={STACK.body}>
              {inboxes.items.map((inbox) => (
                <InboxRows key={inbox.id} inbox={inbox} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-line-soft px-4 py-3 text-xs text-muted">
        The gateway reads job alert emails (LinkedIn, Indeed, The HR Hub) from each inbox that is on, on its regular check (every 30 minutes unless set otherwise), and adds their jobs. Emails stay unread; nothing is sent, moved or deleted. The password is stored encrypted on this computer, never shown again, and never given to agents.
      </p>
    </Module>
  );
}

/** An inbox's row, and under it, when it fails, the reason in words. */
function InboxRows({ inbox }: { inbox: EmailInbox }) {
  const failing = inbox.enabled && inbox.lastError !== null;
  return (
    <>
      <tr className={`${STACK.row} ${failing ? 'border-b-0' : ''} ${inbox.enabled ? '' : 'text-muted'}`}>
        <th scope="row" className={`${STACK.cell} text-left font-normal`}>
          <div className="flex min-w-0 items-start gap-3">
            <SourcePicture platform="email" emailService={emailServiceOf(inbox.host, inbox.address)} decorative />
            <div className="min-w-0">
              <p className="font-bold [overflow-wrap:anywhere]">{inbox.address}</p>
              <p className="num text-xs text-muted">
                {inbox.host}:{inbox.port}
                {inbox.jobCount !== null ? ` · ${String(inbox.jobCount)} ${inbox.jobCount === 1 ? 'job' : 'jobs'}` : ''}
              </p>
              <p className="text-xs">
                <InstructionsLink forValue={`inbox:${inbox.id}`} instructions={inbox.instructions} sendPolicy={inbox.sendPolicy} name={inbox.address} />
              </p>
            </div>
          </div>
        </th>
        <td className={`${STACK.cell} @max-5xl:pl-11`}>
          <CellLabel>Reads mail from</CellLabel>
          <ul className="[overflow-wrap:anywhere]">
            {inbox.senders.map((sender) => (
              <li key={sender}>{sender}</li>
            ))}
          </ul>
        </td>
        <td className={`${STACK.cell} @max-5xl:pl-11`}>
          <CellLabel>Last checked</CellLabel>
          {inbox.lastCheckedAt ? (
            <span className="num block">
              {failing ? 'Last worked ' : null}
              <TimeAgo iso={inbox.lastCheckedAt} />
            </span>
          ) : (
            <span className="text-muted">{failing ? 'Never worked' : inbox.enabled ? 'Not yet' : 'Off'}</span>
          )}
        </td>
        <td className={`${STACK.cell} @max-5xl:pt-1.5 @max-5xl:pl-11`}>
          <EmailInboxControls inbox={inbox} />
        </td>
      </tr>
      {failing ? (
        <tr className={STACK.row}>
          <td colSpan={4} className="px-4 pb-3 @max-5xl:block @max-5xl:p-0 @max-5xl:pl-11">
            <RowAlert title="Failing:">{inbox.lastError}</RowAlert>
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** "4 sites watched · 1 overdue · 1 never swept", with each problem linked to its row. */
function SweepSummaryLine({ sites }: { sites: JobSite[] }) {
  const watched = sites.filter((site) => site.sweep.state !== 'paused');
  if (watched.length === 0) return null;
  const problems = [
    ['overdue', 'overdue'],
    ['never', 'never swept'],
    ['needs_you', 'need you'],
  ] as const;
  const parts = problems.map(([state, words]) => ({ words, list: watched.filter((site) => site.sweep.state === state) })).filter((part) => part.list.length > 0);
  return (
    <p className="text-[0.8125rem]">
      <span className="num font-bold">
        {watched.length} {watched.length === 1 ? 'site' : 'sites'} watched
      </span>
      {parts.length === 0 ? <span className="text-muted"> · all on schedule</span> : null}
      {parts.map((part) => (
        <span key={part.words} className="text-red">
          {' · '}
          <a href={`#site-${part.list[0]?.id ?? ''}`} className="underline">
            {part.list.length} {part.words}
          </a>
        </span>
      ))}
    </p>
  );
}

/** The Sources page's shape while its data loads: header, tabs, then a list beside a side column. */
export function SourcesLoading() {
  return (
    <div className="page-shell flex flex-col" aria-busy="true" aria-label="Loading">
      <PageHeader title="Where your jobs come from">Choose the chats, websites and alert emails the gateway reads.</PageHeader>
      <div className="h-8" />
      <div className="grid grid-cols-1 gap-[inherit] lg:grid-cols-12">
        <div className="module h-[28rem] lg:col-span-8" />
        <div className="module h-48 lg:col-span-4" />
      </div>
    </div>
  );
}
