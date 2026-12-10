import { Suspense } from 'react';
import Loading from '../loading';
import type { Metadata } from 'next';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TabRow } from '@/components/tab-row';
import { z } from 'zod';
import { gateway } from '@/lib/gateway';
import { safeHref } from '@/lib/job-view';
import { SourceIcon, SourceTag } from '@/components/source-icon';
import { BackToTop } from '@/components/back-to-top';
import { Pager } from '@/components/pager';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { parseSources } from '@/lib/sources';
import { InstructionsEditor } from '@/components/instructions-editor';
import { saveChatInstructions, saveSiteInstructions } from './actions';
import { ChatWatchButton } from './chat-watch-button';
import { JobSiteControls } from './job-site-controls';
import { JobSiteForm } from './job-site-form';
import { SiteSweep } from './site-sweep';
import { EmailInboxForm } from './email-inbox-form';
import { EmailInboxControls } from './email-inbox-controls';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export const metadata: Metadata = { title: 'Sources · Job gateway' };

const ROLE_LABELS: Record<string, string> = { job_source: 'Job posts', self: 'Forwards and notes' };

const KIND_WORDS: Record<string, string> = { group: 'group', channel: 'channel', individual: 'contact' };
const platformOf = (platform: string) => (platform === 'telegram' ? 'telegram' : 'whatsapp');

/** Alphabetical, ignoring capitals and accents, with numbers in number order ("Group 2" before "Group 10"). */
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

const paramsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  app: z.string().max(60).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
  /** Job sites filter: those that need you (overdue, never swept, needs you) or the paused ones. */
  sites: z.enum(['attention', 'paused']).optional().catch(undefined),
});

/** Most urgent first, so a long list of sites starts with what needs doing. */
const SWEEP_ORDER: Record<string, number> = { needs_you: 0, overdue: 1, never: 2, due: 3, scheduled: 4, paused: 5 };
const NEEDS_ATTENTION = new Set(['needs_you', 'overdue', 'never']);
/** Filter tabs appear once the list is long enough to need them. */
const SITE_FILTER_FROM = 6;

/** Unwatched chats per page; watched ones are always listed. */
const CHATS_PER_PAGE = 25;

/** Where Previous and More land: the first chat you are not watching, not the top of the page. */
const NOT_WATCHING_ID = 'not-watching';

/**
 * One column template for every source table, so names, dates and controls line up from module to module.
 * The date and the controls get fixed widths (the widest controls, Stop checking, Edit and Remove, fit on
 * one line); the name and the detail share the rest.
 */
/** checked: the width of the third column (the job sites' Sweep column holds a picker and a button). */
function SourceColumns({ detail, checked = 'w-32', controls = 'w-[19rem]' }: { detail?: string; checked?: string; controls?: string }) {
  return (
    <colgroup className="@max-5xl:hidden">
      <col />
      <col className={detail} />
      <col className={checked} />
      <col className={controls} />
    </colgroup>
  );
}

/**
 * A source list is a table only when its own area (a size container, see SourceBody) is at least 64 rem
 * wide: that is what an address, its senders, a date and three buttons need side by side. Narrower (a
 * phone, a tablet, or a laptop where the form panel takes 40%) each row stacks as a block: name, labelled
 * detail, last checked, controls, so nothing sits off screen and no address breaks mid-word. So it never
 * needs to scroll sideways. Its box is relative so the screen-reader-only labels inside cannot widen the page.
 */
const STACK = {
  scroller: 'relative',
  table: 'w-full border-collapse text-[0.8125rem] @max-5xl:block @5xl:table-fixed',
  body: '@max-5xl:block',
  row: 'border-b border-line-soft align-top last:border-b-0 @max-5xl:block @max-5xl:px-3 @max-5xl:py-2',
  cell: 'px-3 py-2 @max-5xl:block @max-5xl:px-0 @max-5xl:py-1',
} as const;

/**
 * The job sites list has three columns (what to look for sits under the site's name), so it is a table
 * from 42 rem of list width, which a laptop screen gives it, and stacks only on tablets and phones.
 */
const SITE_STACK = {
  table: 'w-full border-collapse text-[0.8125rem] @max-2xl:block @2xl:table-fixed',
  body: '@max-2xl:block',
  row: 'border-b border-line-soft align-top last:border-b-0 @max-2xl:block @max-2xl:px-3 @max-2xl:py-2',
  cell: 'px-3 py-2 @max-2xl:block @max-2xl:px-0 @max-2xl:py-1',
} as const;

/** The column's name over a stacked cell; the table head says it once the list is a table. */
function CellLabel({ children }: { children: string }) {
  return <span className="block text-xs text-muted @5xl:hidden">{children}</span>;
}

function SourceTableHead({ name, detail, checked }: { name: string; detail: string; checked: string }) {
  return (
    <thead className="@max-5xl:hidden">
      <tr className="border-b border-line text-left text-xs text-muted">
        <th scope="col" className="px-3 py-1.5 font-bold">{name}</th>
        <th scope="col" className="px-3 py-1.5 font-bold">{detail}</th>
        <th scope="col" className="px-3 py-1.5 font-bold">{checked}</th>
        <th scope="col" className="px-3 py-1.5 font-bold">
          <span className="sr-only">Controls</span>
        </th>
      </tr>
    </thead>
  );
}

/**
 * A source module's body: the list on the left with a note on how the source is used along its foot, and
 * the add form in a ruled panel at the right: 40% of the module, 24 to 44 rem (under the list below 1024 px).
 * The panel is a size container, so a form can use two columns when it is wide enough.
 */
function SourceBody({ formId, formTitle, form, note, narrowForm = false, children }: { formId: string; formTitle: string; form: React.ReactNode; note: string; narrowForm?: boolean; children: React.ReactNode }) {
  return (
    // narrowForm: a two-field form (job sites) needs less room, which leaves the list enough width to be a table on a laptop.
    <div className={`grid grid-cols-1 ${narrowForm ? 'lg:grid-cols-[minmax(0,1fr)_minmax(19rem,min(30%,36rem))]' : 'lg:grid-cols-[minmax(0,1fr)_minmax(24rem,min(40%,44rem))]'}`}>
      <div className="@container flex min-w-0 flex-col">
        {children}
        <p className="mt-auto border-t border-line-soft p-3 text-xs text-muted">{note}</p>
      </div>
      <section aria-labelledby={formId} className="@container border-t border-line lg:border-t-0 lg:border-l">
        {/* Stays in view beside a long list, so adding another source never means scrolling back up. */}
        <div className="lg:sticky lg:top-2">
          <h3 id={formId} className="px-3 pt-3 text-[0.8125rem] font-bold">
            {formTitle}
          </h3>
          {form}
        </div>
      </section>
    </div>
  );
}

async function SourcesContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { q, page } = parsed;
  const apps = parseSources(parsed.app, ['whatsapp', 'telegram'] as const);
  const app = apps.length === 1 ? apps[0] : undefined;
  const chatFilter = { ...(q ? { q } : {}), ...(app ? { platform: app } : {}) };
  const [sites, watched, groups, channels, instructions, inboxes] = await Promise.all([
    gateway.jobSites(),
    gateway.watchedChats(),
    gateway.groupChats(chatFilter),
    gateway.channelChats(chatFilter),
    gateway.instructions(),
    // A gateway started before inboxes existed has no such route: say so here instead of failing the page.
    gateway.emailInboxes().catch(() => null),
  ]);
  // What each app's send setting resolves to, for the "Follow" choice in a chat's or site's box.
  const platformPolicy = new Map(instructions.platforms.map((platform) => [platform.platform, platform.effectiveSendPolicy]));
  const inheritsFrom = (platform: 'whatsapp' | 'telegram' | 'web', label: string) => ({
    label,
    policy: platformPolicy.get(platform) ?? instructions.general.effectiveSendPolicy,
  });
  // WhatsApp channels cannot be read, so only Telegram channels are offered.
  const offered = [...groups.items, ...channels.items.filter((chat) => chat.platform === 'telegram')];
  // Your own chats (WhatsApp second number, Telegram Saved Messages) are pinned first: they are always watched.
  // Your own two chats (second number, Saved Messages) stay first; every other watched group, channel and
  // chat follows in alphabetical order across both apps, so a newly watched one lands in its place.
  const watchedChats = [...watched.items].sort(
    (a, b) =>
      Number(b.role === 'self') - Number(a.role === 'self') ||
      (a.role === 'self' ? a.platform.localeCompare(b.platform) : byName(a.name ?? 'Unnamed group', b.name ?? 'Unnamed group')),
  );
  // Sites you are watching first, then switched-off ones, each alphabetical.
  const allSites = [...sites.items].sort(
    (a, b) =>
      (SWEEP_ORDER[a.sweep.state] ?? 9) - (SWEEP_ORDER[b.sweep.state] ?? 9) ||
      (a.sweep.nextDueAt ?? '').localeCompare(b.sweep.nextDueAt ?? '') ||
      byName(a.name, b.name),
  );
  const siteCounts = {
    all: allSites.length,
    attention: allSites.filter((site) => NEEDS_ATTENTION.has(site.sweep.state)).length,
    paused: allSites.filter((site) => site.sweep.state === 'paused').length,
  };
  const siteFilter = allSites.length >= SITE_FILTER_FROM ? parsed.sites : undefined;
  const siteList = allSites.filter((site) =>
    siteFilter === 'attention' ? NEEDS_ATTENTION.has(site.sweep.state) : siteFilter === 'paused' ? site.sweep.state === 'paused' : true,
  );
  const siteFilterHref = (value: 'attention' | 'paused' | undefined) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (app) params.set('app', app);
    if (value) params.set('sites', value);
    const text = params.toString();
    return `${text ? `/sources?${text}` : '/sources'}#job-sites`;
  };
  const chatPageHref = (to: number) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (app) params.set('app', app);
    if (to > 1) params.set('page', String(to));
    const text = params.toString();
    return `${text ? `/sources?${text}` : '/sources'}#${NOT_WATCHING_ID}`;
  };
  const otherGroups = offered
    .filter((chat) => !chat.monitored)
    .sort((a, b) => a.platform.localeCompare(b.platform) || (a.name ?? '').localeCompare(b.name ?? ''));

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 id="sources-title" tabIndex={-1} className="sr-only">
        Sources
      </h1>
      <BackToTop headingId="sources-title" />
      {/* Links from other pages (the setup checklist: #chats, #alert-inboxes, #job-sites) land on their section once it has streamed in. */}
      <ScrollToHash />

      <Module id="job-sites" title="Job sites" className="scroll-mt-2 lg:col-span-12">
        <SourceBody
          formId="add-site-title"
          formTitle="Add a job site"
          form={<JobSiteForm />}
          narrowForm
          note="Your agent sweeps each site that is on, as often as you set, and reports the jobs it finds here. When a sweep falls due the gateway wakes your agent; a site it has not swept within an hour turns red. It does not create accounts or get past CAPTCHAs: if a site needs you to sign in, the site shows Needs you."
        >
          <SweepSummaryLine sites={allSites} />
          {allSites.length >= SITE_FILTER_FROM ? (
            <TabRow
              label="Filter job sites"
              joined
              scroll={false}
              className="px-3 pt-2"
              tabs={([
                [undefined, 'All', siteCounts.all],
                ['attention', 'Need attention', siteCounts.attention],
                ['paused', 'Paused', siteCounts.paused],
              ] as const).map(([value, text, count]) => ({
                key: text,
                href: siteFilterHref(value),
                current: siteFilter === value,
                label: text,
                count,
              }))}
            />
          ) : null}
          {sites.items.length === 0 ? (
            <p className="p-3 text-[0.8125rem] text-muted">No job sites yet. Paste one and your agent searches it the next time it looks for jobs.</p>
          ) : (
            <div className={STACK.scroller}>
              {/* Its own breakpoint (42 rem of list width): a table from laptop width up, so a long list stays short. */}
              <table className={SITE_STACK.table}>
                <colgroup className="@max-2xl:hidden">
                  <col />
                  <col className="w-[21rem] @3xl:w-[24rem] @5xl:w-[26rem]" />
                  <col className="w-[13.5rem]" />
                </colgroup>
                <thead className="@max-2xl:hidden">
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th scope="col" className="px-3 py-1.5 font-bold">Site and what to look for</th>
                    <th scope="col" className="px-3 py-1.5 font-bold">Sweep</th>
                    <th scope="col" className="px-3 py-1.5 font-bold">
                      <span className="sr-only">Controls</span>
                    </th>
                  </tr>
                </thead>
                <tbody className={SITE_STACK.body}>
                  {siteList.map((site) => {
                    const href = safeHref(site.url);
                    return (
                      <tr key={site.id} id={`site-${site.id}`} className={`${SITE_STACK.row} scroll-mt-20 ${site.enabled ? '' : 'text-muted'}`}>
                        <th scope="row" className={`${SITE_STACK.cell} min-w-0 text-left font-normal`}>
                          <div className="flex flex-wrap items-center gap-1.5 font-bold">
                            <SourceIcon platform="web" />
                            {site.name}
                            <InstructionsEditor id={`site-instructions-${site.id}`} subject={site.name} instructions={site.instructions} sendPolicy={site.sendPolicy} inherits={inheritsFrom('web', 'Job sites')} save={saveSiteInstructions.bind(null, site.id)} />
                          </div>
                          {/* Address and job count share one line, then what to look for, so each site stays short. */}
                          <p className="flex min-w-0 gap-1 text-xs text-muted">
                            {href ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <a href={href} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate underline">
                                    {site.url}
                                  </a>
                                </TooltipTrigger>
                                <TooltipContent>{site.url}</TooltipContent>
                              </Tooltip>
                            ) : null}
                            <span className="num shrink-0">
                              {href ? '· ' : ''}
                              {site.jobCount} {site.jobCount === 1 ? 'job' : 'jobs'}{site.createdBy === 'agent' ? ' · added by agent' : ''}
                            </span>
                          </p>
                          <p className="line-clamp-1 text-xs">
                            <span className="text-muted">Looking for: </span>
                            {site.searchFor ?? <span className="text-muted">anything that fits you</span>}
                          </p>
                        </th>
                        <td className={`${SITE_STACK.cell} @max-2xl:max-w-xl`}>
                          <SiteSweep id={site.id} name={site.name} sweep={site.sweep} lastCheckedAt={site.lastCheckedAt} lastCheckNote={site.lastCheckNote} />
                        </td>
                        <td className={`${SITE_STACK.cell} @max-2xl:pt-1.5`}>
                          <JobSiteControls id={site.id} name={site.name} enabled={site.enabled} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SourceBody>
      </Module>

      <Module id="alert-inboxes" title="Alert email inboxes" className="scroll-mt-2 lg:col-span-12">
        {inboxes ? (
          <SourceBody
            formId="add-inbox-title"
            formTitle="Add an alert email inbox"
            form={<EmailInboxForm defaultSenders={inboxes.defaultSenders} />}
            note="The gateway reads job alert emails (LinkedIn, Indeed, The HR Hub) from each inbox that is on, on its regular check (every 30 minutes unless set otherwise), and adds their jobs. Emails stay unread; nothing is sent, moved or deleted. The password is stored encrypted on this computer, never shown again, and never given to agents."
          >
            {inboxes.items.length === 0 ? (
              <p className="p-3 text-[0.8125rem] text-muted">No inboxes yet. Add the one your job alerts arrive in, and add more if alerts go to several addresses.</p>
            ) : (
              <div className={STACK.scroller}>
                <table className={STACK.table}>
                  <SourceColumns />
                  <SourceTableHead name="Inbox" detail="Reads mail from" checked="Last checked" />
                  <tbody className={STACK.body}>
                    {inboxes.items.map((inbox) => (
                      <tr key={inbox.id} className={`${STACK.row} ${inbox.enabled ? '' : 'text-muted'}`}>
                        <th scope="row" className={`${STACK.cell} text-left font-normal`}>
                          <span className="flex items-center gap-1.5 font-bold [overflow-wrap:anywhere]">
                            <SourceIcon platform="email" />
                            {inbox.address}
                          </span>
                          <span className="num block text-xs text-muted">
                            {inbox.host}:{inbox.port}
                          </span>
                        </th>
                        <td className={STACK.cell}>
                          <CellLabel>Reads mail from</CellLabel>
                          <ul className="[overflow-wrap:anywhere]">
                            {inbox.senders.map((sender) => (
                              <li key={sender}>{sender}</li>
                            ))}
                          </ul>
                        </td>
                        <td className={STACK.cell}>
                          <CellLabel>Last checked</CellLabel>
                          {inbox.lastError && inbox.enabled ? <span className="block text-red">Failing: {inbox.lastError}</span> : null}
                          {inbox.lastCheckedAt ? (
                            <span className="num block">
                              {inbox.lastError && inbox.enabled ? 'Last worked ' : null}
                              <TimeAgo iso={inbox.lastCheckedAt} />
                            </span>
                          ) : inbox.lastError && inbox.enabled ? null : (
                            <span className="text-muted">{inbox.enabled ? 'Not yet' : 'Off'}</span>
                          )}
                        </td>
                        <td className={`${STACK.cell} @max-5xl:pt-1.5`}>
                          <EmailInboxControls inbox={inbox} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SourceBody>
        ) : (
          <p className="p-3 text-[0.8125rem] text-red">Could not load inboxes. Restart the gateway so it has this feature, then reload this page.</p>
        )}
      </Module>

      <Module id="chats" title="Chats" className="scroll-mt-2 lg:col-span-12">
        <form action="/sources" role="search" className="flex flex-wrap items-end gap-2 border-b border-line-soft p-3">
          <div className="min-w-48 flex-1">
            <Label htmlFor="chat-q" className="text-xs">Find a chat</Label>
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
        <ul>
          {watchedChats.map((chat) => {
            const name = chat.role === 'self' && chat.platform !== 'telegram' ? 'Your second number' : (chat.name ?? 'Unnamed group');
            return (
              <li key={chat.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line-soft px-3 py-2 text-[0.8125rem]">
                <span className="font-bold">{name}</span>
                <SourceTag platform={platformOf(chat.platform)} kind={KIND_WORDS[chat.type] ?? chat.type} />
                <span className="text-xs text-muted">· watching · {chat.role ? (ROLE_LABELS[chat.role] ?? chat.role) : 'Messages'}</span>
                <InstructionsEditor
                  id={`chat-instructions-${chat.id}`}
                  subject={name}
                  instructions={chat.instructions}
                  sendPolicy={chat.sendPolicy}
                  inherits={chat.platform === 'telegram' ? inheritsFrom('telegram', 'Telegram') : inheritsFrom('whatsapp', 'WhatsApp')}
                  save={saveChatInstructions.bind(null, chat.id)}
                />
                {chat.messageCount === 0 && chat.role === 'job_source' ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span tabIndex={0} className="ml-auto text-xs text-muted underline decoration-dotted underline-offset-2">
                        Waiting for its first message
                        <span className="sr-only">: WhatsApp only lets the gateway fetch older posts once the group has a new one.</span>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>WhatsApp only lets the gateway fetch older posts once the group has a new one, so a quiet group fills in after its next post.</TooltipContent>
                  </Tooltip>
                ) : (
                  <span className="num ml-auto text-xs text-muted">{chat.messageCount} messages</span>
                )}
                {chat.role === 'self' ? null : <ChatWatchButton id={chat.id} name={name} watched />}
              </li>
            );
          })}
          {otherGroups.slice((page - 1) * CHATS_PER_PAGE, page * CHATS_PER_PAGE).map((group, index) => {
            const name = group.name ?? 'Unnamed group';
            return (
              <li
                key={group.id}
                id={index === 0 ? NOT_WATCHING_ID : undefined}
                className="flex scroll-mt-2 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line-soft px-3 py-2 text-[0.8125rem] text-muted"
              >
                <span className="font-bold text-ink">{name}</span>
                <SourceTag platform={platformOf(group.platform)} kind={KIND_WORDS[group.type] ?? group.type} />
                <span className="ml-auto">
                  <ChatWatchButton id={group.id} name={name} watched={false} />
                </span>
              </li>
            );
          })}
        </ul>
        <ScrollToHash id={NOT_WATCHING_ID} changeKey={`${String(page)}-${q ?? ''}-${app ?? ''}`} />
        {watched.items.length === 0 && otherGroups.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No groups found yet. They appear once the gateway has connected.</p>
        ) : null}
        <Pager
          label="Chat pages"
          backLabel="Previous"
          forwardLabel="More"
          keepScroll
          page={page}
          newerHref={page > 1 ? chatPageHref(page - 1) : null}
          olderHref={page * CHATS_PER_PAGE < otherGroups.length ? chatPageHref(page + 1) : null}
        />
        <p className="p-3 text-xs text-muted">
          A red Stop watching button means it is being watched. Watching a group captures its posts from now on; earlier WhatsApp posts are not fetched.
          Your WhatsApp second number and your Telegram Saved Messages are always watched as your forwards and notes. The scroll icon holds
          your instructions for the agent (filled when set): how to treat a chat, for example that a channel posts new project launches to reach out to rather than jobs. Only you
          see these controls; agents cannot change which chats are watched or what the instructions say.
        </p>
      </Module>
    </div>
  );
}

/**
 * The page frame shows at once; its gateway data streams in behind this boundary, so changing a
 * filter or page shows the skeleton instead of waiting with nothing on screen.
 */
export default function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <SourcesContent searchParams={searchParams} />
    </Suspense>
  );
}

/** "4 sites watched · 1 overdue · 1 never swept", with each problem linked to its row. */
function SweepSummaryLine({ sites }: { sites: { id: string; name: string; sweep: { state: string } }[] }) {
  const watched = sites.filter((site) => site.sweep.state !== 'paused');
  if (watched.length === 0) return null;
  const problems = [
    ['overdue', 'overdue'],
    ['never', 'never swept'],
    ['needs_you', 'need you'],
  ] as const;
  const parts = problems
    .map(([state, words]) => ({ words, list: watched.filter((site) => site.sweep.state === state) }))
    .filter((part) => part.list.length > 0);
  return (
    <p className="px-3 pt-3 text-[0.8125rem]">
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
