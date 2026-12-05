import { Suspense } from 'react';
import Loading from '../loading';
import type { Metadata } from 'next';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { z } from 'zod';
import { gateway } from '@/lib/gateway';
import { safeHref } from '@/lib/job-view';
import { SourceIcon, SourceTag } from '@/components/source-icon';
import { Pager } from '@/components/pager';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { parseSources } from '@/lib/sources';
import { InstructionsEditor } from '@/components/instructions-editor';
import { saveChatInstructions, saveSiteInstructions } from './actions';
import { ChatWatchButton } from './chat-watch-button';
import { JobSiteControls } from './job-site-controls';
import { JobSiteForm } from './job-site-form';

export const metadata: Metadata = { title: 'Sources · Job gateway' };

const ROLE_LABELS: Record<string, string> = { job_source: 'Job posts', self: 'Forwards and notes' };

const KIND_WORDS: Record<string, string> = { group: 'group', channel: 'channel', individual: 'contact' };
const platformOf = (platform: string) => (platform === 'telegram' ? 'telegram' : 'whatsapp');

const paramsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  app: z.string().max(60).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
});

/** Unwatched chats per page; watched ones are always listed. */
const CHATS_PER_PAGE = 25;

async function SourcesContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { q, page } = parsed;
  const apps = parseSources(parsed.app, ['whatsapp', 'telegram'] as const);
  const app = apps.length === 1 ? apps[0] : undefined;
  const chatFilter = { ...(q ? { q } : {}), ...(app ? { platform: app } : {}) };
  const [sites, watched, groups, channels, instructions] = await Promise.all([gateway.jobSites(), gateway.watchedChats(), gateway.groupChats(chatFilter), gateway.channelChats(chatFilter), gateway.instructions()]);
  // What each app's send setting resolves to, for the "Follow" choice in a chat's or site's box.
  const platformPolicy = new Map(instructions.platforms.map((platform) => [platform.platform, platform.effectiveSendPolicy]));
  const inheritsFrom = (platform: 'whatsapp' | 'telegram' | 'web', label: string) => ({
    label,
    policy: platformPolicy.get(platform) ?? instructions.general.effectiveSendPolicy,
  });
  // WhatsApp channels cannot be read, so only Telegram channels are offered.
  const offered = [...groups.items, ...channels.items.filter((chat) => chat.platform === 'telegram')];
  // Your own chats (WhatsApp second number, Telegram Saved Messages) are pinned first: they are always watched.
  const watchedChats = [...watched.items].sort((a, b) => Number(b.role === 'self') - Number(a.role === 'self') || a.platform.localeCompare(b.platform));
  const chatPageHref = (to: number) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (app) params.set('app', app);
    if (to > 1) params.set('page', String(to));
    const text = params.toString();
    return text ? `/sources?${text}` : '/sources';
  };
  const otherGroups = offered
    .filter((chat) => !chat.monitored)
    .sort((a, b) => a.platform.localeCompare(b.platform) || (a.name ?? '').localeCompare(b.name ?? ''));

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 className="sr-only">Sources</h1>

      <Module title="Add a job site" className="lg:col-span-4 lg:self-start">
        <JobSiteForm />
        <p className="border-t border-line-soft p-3 text-xs text-muted">
          Your agent searches each site that is on and reports the jobs it finds here. It does not create accounts or get past
          CAPTCHAs: if a site needs you to sign in, it says so under Last searched.
        </p>
      </Module>

      <Module title="Job sites" className="lg:col-span-8">
        {sites.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No job sites yet. Paste one and your agent searches it the next time it looks for jobs.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-[0.8125rem]">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th scope="col" className="px-3 py-1.5 font-bold">Site</th>
                  <th scope="col" className="px-3 py-1.5 font-bold">Looking for</th>
                  <th scope="col" className="px-3 py-1.5 font-bold">Last searched</th>
                  <th scope="col" className="px-3 py-1.5 text-right font-bold">Jobs</th>
                  <th scope="col" className="px-3 py-1.5 font-bold">Agent</th>
                </tr>
              </thead>
              <tbody>
                {sites.items.map((site) => {
                  const href = safeHref(site.url);
                  return (
                    <tr key={site.id} className={`border-b border-line-soft align-top last:border-b-0 ${site.enabled ? '' : 'text-muted'}`}>
                      <th scope="row" className="px-3 py-2 text-left font-normal">
                        <div className="flex flex-wrap items-center gap-1.5 font-bold">
                          <SourceIcon platform="web" />
                          {site.name}
                          <InstructionsEditor id={`site-instructions-${site.id}`} subject={site.name} instructions={site.instructions} sendPolicy={site.sendPolicy} inherits={inheritsFrom('web', 'Job sites')} save={saveSiteInstructions.bind(null, site.id)} />
                        </div>
                        {href ? (
                          <a href={href} target="_blank" rel="noreferrer noopener" className="block max-w-[16rem] truncate text-xs text-muted underline" title={site.url}>
                            {site.url}
                          </a>
                        ) : null}
                        {site.createdBy === 'agent' ? <span className="block text-xs text-muted">Added by agent</span> : null}
                      </th>
                      <td className="px-3 py-2">{site.searchFor ?? <span className="text-muted">Anything that fits you</span>}</td>
                      <td className="px-3 py-2">
                        {site.lastCheckedAt ? (
                          <>
                            <span className="num block">
                              <TimeAgo iso={site.lastCheckedAt} />
                            </span>
                            {site.lastCheckNote ? <span className="block text-xs text-muted">{site.lastCheckNote}</span> : null}
                          </>
                        ) : (
                          <span className="text-muted">Not yet</span>
                        )}
                      </td>
                      <td className="num px-3 py-2 text-right">{site.jobCount}</td>
                      <td className="px-3 py-2">
                        <JobSiteControls id={site.id} name={site.name} enabled={site.enabled} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Module>

      <Module title="Chats" className="lg:col-span-12">
        <form action="/sources" role="search" className="flex flex-wrap items-end gap-2 border-b border-line-soft p-3">
          <div className="min-w-48 flex-1">
            <label htmlFor="chat-q" className="text-xs font-bold">Find a chat</label>
            <input id="chat-q" name="q" type="search" defaultValue={q ?? ''} placeholder="Group or channel name" className="field mt-1" />
          </div>
          <div className="min-w-56">
            <span className="text-xs font-bold">Apps</span>
            <div className="mt-1">
              <SourceMultiSelect options={['whatsapp', 'telegram']} selected={apps} name="app" mode="form" />
            </div>
          </div>
          <button type="submit" className="btn">Filter</button>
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
                <span className="num ml-auto text-xs text-muted">{chat.messageCount} messages</span>
                {chat.role === 'self' ? null : <ChatWatchButton id={chat.id} name={name} watched />}
              </li>
            );
          })}
          {otherGroups.slice((page - 1) * CHATS_PER_PAGE, page * CHATS_PER_PAGE).map((group) => {
            const name = group.name ?? 'Unnamed group';
            return (
              <li key={group.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line-soft px-3 py-2 text-[0.8125rem] text-muted">
                <span className="font-bold text-ink">{name}</span>
                <SourceTag platform={platformOf(group.platform)} kind={KIND_WORDS[group.type] ?? group.type} />
                <span className="ml-auto">
                  <ChatWatchButton id={group.id} name={name} watched={false} />
                </span>
              </li>
            );
          })}
        </ul>
        {watched.items.length === 0 && otherGroups.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No groups found yet. They appear once the gateway has connected.</p>
        ) : null}
        <Pager
          label="Chat pages"
          backLabel="Previous"
          forwardLabel="More"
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
