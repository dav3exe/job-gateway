'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Layers } from 'lucide-react';
import { BackLink } from '@/components/back-link';
import { LoadFailed } from '@/components/load-failed';
import { MessageItem } from '@/components/message-item';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { SourceIcon } from '@/components/source-icon';
import { SourcePicture } from '@/components/source-picture';
import { StatusBadge } from '@/components/status-badge';
import { TabRow } from '@/components/tab-row';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ExpandableText } from '@/components/expandable-text';
import { ConversationBody, RouteSkeleton } from '@/components/page-skeletons';
import { SkelModule } from '@/components/skeleton';
import { GatewayError } from '@/lib/gateway-core';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import { charCount, firstChars } from '@/lib/text';
import { formatFull, formatWhen } from '@/lib/format';
import { jobCompany, jobTitle, originLabel, sourceLabel } from '@/lib/job-view';
import { cn } from '@/lib/utils';
import { useListPlace } from '@/hooks/use-list-place';
import type { Chat, Job, Message, SearchHit } from '@/schemas/gateway.schema';

const SOURCES = [
  { key: 'all', label: 'Everywhere' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'web', label: 'Websites' },
  { key: 'email', label: 'Emails' },
] as const;
type SourceKey = (typeof SOURCES)[number]['key'];
export type SearchApp = Exclude<SourceKey, 'all'>;

/** Searches the owner can try from the resting page. */
const EXAMPLES = ['night shift nursing', 'remote bookkeeping', 'driving jobs, home on weekends'];


function searchHref({ q, app, result }: { q?: string | undefined; app?: SourceKey | undefined; result?: string | undefined }): string {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (app && app !== 'all') params.set('app', app);
  if (result) params.set('result', result);
  const text = params.toString();
  return `/search${text ? `?${text}` : ''}`;
}

/** The link that opens a message in its chat on Messages (the agreed address), scrolled to it. */
function inChatHref(message: Message): string {
  return `/messages?chat=${encodeURIComponent(message.chatId)}&message=${encodeURIComponent(message.id)}&at=${encodeURIComponent(message.sentAt)}#msg-${message.id}`;
}

const jobHref = (id: string) => `/jobs?job=${encodeURIComponent(id)}`;

const hitId = (hit: SearchHit) => ('job' in hit ? hit.job.id : hit.message.id);

/** The words of the search worth marking in a result (three letters or more). */
function queryWords(q: string): string[] {
  return [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3))];
}

/** About two lines of the result's text, starting near the first word of the search it contains. */
function excerptOf(text: string, words: string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  const first = Math.min(...words.map((word) => lower.indexOf(word)).filter((at) => at >= 0), Number.POSITIVE_INFINITY);
  const start = Number.isFinite(first) && first > 60 ? flat.lastIndexOf(' ', first - 40) + 1 : 0;
  // start is just after a space, so slicing there is safe; the length is counted in whole characters.
  const rest = flat.slice(start);
  return `${start > 0 ? '…' : ''}${firstChars(rest, 200)}${charCount(rest) > 200 ? '…' : ''}`;
}

/** The text with the search's words in bold, so you see why it matched (when the words themselves appear). */
function Marked({ text, words }: { text: string; words: string[] }): ReactNode {
  if (words.length === 0) return text;
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(pattern).map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className="bg-transparent font-bold text-ink">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

/** The message's own words, its flyer text or its transcript: the first that holds a word of the search, else the first there is. */
function messageText(message: Message, words: string[]): string {
  const texts = [message.text, message.ocrText, message.transcript].map((text) => text?.trim() ?? '').filter(Boolean);
  return texts.find((text) => words.some((word) => text.toLowerCase().includes(word))) ?? texts[0] ?? '';
}

/** Why search by meaning is off: its models are not downloaded, or this computer cannot run them (Intel Macs). */
type SearchOff = 'models' | 'computer';

/** The Search page, read from the gateway in the browser (H4). The address is parsed in page.tsx. */
export function SearchView({ q, app, result }: { q: string | undefined; app: SearchApp | undefined; result: string | undefined }) {
  const query = q && q.length >= 2 ? q : undefined;
  const search = useQuery({
    queryKey: gatewayKeys.search({ q: query, app }),
    queryFn: async (): Promise<{ hits: SearchHit[]; off: SearchOff | null }> => {
      try {
        return { hits: (await browserGateway.search({ q: query ?? '', ...(app ? { platform: app } : {}), limit: 25 })).items, off: null };
      } catch (error) {
        // Search by meaning needs the gateway's models, and a computer that can run them; without either it says so instead of failing.
        if (error instanceof GatewayError && error.code === 'FEATURE_UNAVAILABLE') return { hits: [], off: 'models' };
        if (error instanceof GatewayError && error.code === 'FEATURE_UNSUPPORTED') return { hits: [], off: 'computer' };
        throw error;
      }
    },
    enabled: query !== undefined,
    placeholderData: keepPreviousData,
  });
  useListPlace(result);
  if (query && search.isError) return <LoadFailed error={search.error} onRetry={() => search.refetch()} />;
  if (query && !search.data) return <SearchLoading />;
  const hits = query ? (search.data?.hits ?? []) : [];
  const off = query ? (search.data?.off ?? null) : null;
  const words = query ? queryWords(query) : [];
  const selected = hits.find((hit) => hitId(hit) === result) ?? hits[0];
  // Below 1024 px the results and the one opened are two views, as on Jobs and Messages.
  const reading = result !== undefined && hits.length > 0;

  return (
    <div className="page-shell flex flex-col">
      <div className={reading ? 'max-lg:sr-only' : undefined}>
        <PageHeader title="Search">
          <p>Describe what you remember. It finds the post even if it used other words.</p>
        </PageHeader>
      </div>
      <div className={cn('flex flex-col items-start gap-5 [&>form]:w-full', reading && 'max-lg:hidden')}>
        <form action="/search" role="search" className="flex max-w-4xl gap-2">
          {app ? <input type="hidden" name="app" value={app} /> : null}
          <label htmlFor="q" className="sr-only">
            What are you looking for?
          </label>
          <Input id="q" name="q" type="search" defaultValue={q ?? ''} placeholder="Night shift nursing jobs near Toronto" className="min-h-12 min-w-0 flex-1" />
          <Button type="submit" variant="primary" className="min-h-12 px-6">
            Search
          </Button>
        </form>
        <TabRow
          label="Where to search"
          scroll={false}
          tabs={SOURCES.map((item) => ({
            key: item.key,
            href: searchHref({ q: query, app: item.key }),
            current: (app ?? 'all') === item.key,
            // Each app's mark (Everywhere: layers), white on the current tab like its words (Tolu, 11 Dec 2026).
            // Phones: the four apps show their mark alone (the word stays for screen readers), so the five tabs
            // fit one row; Everywhere keeps its word. From 640 px every tab shows mark and word.
            icon:
              item.key === 'all' ? (
                <Layers aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
              ) : (
                <SourceIcon platform={item.key} tone="current" decorative className="size-4" />
              ),
            label: item.key === 'all' ? item.label : <span className="sr-only sm:not-sr-only">{item.label}</span>,
          }))}
        />
      </div>

      {!query ? (
        <Module title="Try a search">
          <div className="flex flex-col gap-3 p-5 text-[0.8125rem]">
            <p className="max-w-2xl text-muted">It looks through your chats, flyers, voice notes, job websites and alert emails.</p>
            <ul className="flex flex-wrap gap-2">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <Button asChild size="sm">
                    <Link href={searchHref({ q: example, app })}>{example}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </Module>
      ) : off === 'computer' ? (
        <Module title="Search does not work on this computer">
          <p className="px-5 py-4 text-[0.8125rem]">
            Macs with an Intel chip can&apos;t run this search. Everything else works, and your agent can still find posts for you: just ask it.
          </p>
        </Module>
      ) : off === 'models' ? (
        <Module title="Search needs one download first">
          <p className="px-5 py-4 text-[0.8125rem]">
            Open the Job Gateway app on this computer and press <span className="font-bold">Download</span> under Voice notes and search. It takes a few minutes, and you only do it once.
          </p>
        </Module>
      ) : hits.length === 0 ? (
        <Module title="No results">
          <p className="px-5 py-4 text-[0.8125rem] text-muted">
            Nothing close to &ldquo;{query}&rdquo;{app ? ' here' : ''}. Try other words{app ? ' or search everywhere' : ''}. If you have just set up, there may be little to find yet.{' '}
            <Link href="/sources" className="underline">
              Choose sources
            </Link>
          </p>
        </Module>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(20rem,30rem)_minmax(0,1fr)]">
          {/* min-w-0 on both panes: a grid item is as wide as its longest line otherwise, and long titles pushed the phone page sideways. */}
          <Module title="Results" aside={<span className="num">{hits.length}</span>} className={cn('min-w-0', reading && 'max-lg:hidden')}>
            <ul aria-label={`Results for ${query}`}>
              {hits.map((hit) => (
                <li key={hitId(hit)}>
                  <ResultRow hit={hit} words={words} href={searchHref({ q: query, app, result: hitId(hit) })} current={selected !== undefined && hitId(hit) === hitId(selected)} />
                </li>
              ))}
            </ul>
          </Module>
          {selected ? (
            <div className={cn('flex min-w-0 flex-col gap-4', reading ? 'has-arrived-page' : 'max-lg:hidden')}>
              <BackLink href={searchHref({ q: query, app })} label="Results" />
              {'job' in selected ? <SelectedJob job={selected.job} words={words} /> : <SelectedMessageRead message={selected.message} />}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ResultRow({ hit, words, href, current }: { hit: SearchHit; words: string[]; href: string; current: boolean }) {
  const isJob = 'job' in hit;
  const title = isJob ? jobTitle(hit.job) : originLabel({ role: hit.message.chatRole, chatName: hit.message.chatName, isForwarded: hit.message.isForwarded });
  const platform = isJob ? hit.job.post.platform : hit.message.platform;
  const sentAt = isJob ? hit.job.post.sentAt : hit.message.sentAt;
  const where = isJob ? [jobCompany(hit.job), sourceLabel(hit.job)].filter(Boolean).join(' · ') : hit.message.job ? 'Became a job' : null;
  const text = isJob ? (hit.job.post.text ?? '') : messageText(hit.message, words);
  return (
    // One column no wider than the row: the grid's default column grows to the longest line instead.
    <Link href={href} scroll={false} aria-current={current ? 'true' : undefined} className="row-link grid-cols-[minmax(0,1fr)]">
      <span className="flex min-w-0 items-baseline gap-2">
        <SourceIcon platform={platform} className="size-3.5 shrink-0 self-center" />
        <span className="truncate text-[0.8125rem] font-bold">{title}</span>
        <time dateTime={sentAt} className="num ml-auto shrink-0 text-[0.6875rem] text-muted">
          {formatWhen(sentAt)}
        </time>
      </span>
      {where ? <span className="-mt-2 block truncate text-xs text-muted">{where}</span> : null}
      {text ? (
        <span className="-mt-1.5 line-clamp-2 text-xs text-muted">
          <Marked text={excerptOf(text, words)} words={words} />
        </span>
      ) : null}
    </Link>
  );
}

/** How many messages before a result are shown with it, so it reads in its chat. */
const CONTEXT_BEFORE = 2;
/** Reading the context: pages of this size (the first is usually enough). */
const CONTEXT_PAGE_SIZE = 20;

/** The result with the messages sent just before it in its chat, oldest first; the result alone when they cannot be read. */
/** The result's chat (for its picture; the platform icon if it cannot be read) and the messages before it, read together. */
async function selectedContext(message: Message): Promise<{ chat: Chat | null; context: Message[] }> {
  const [chat, context] = await Promise.all([browserGateway.chat(message.chatId).catch(() => null), contextOf(message)]);
  return { chat, context };
}

async function contextOf(message: Message): Promise<Message[]> {
  // Newest first, up to just after the result. Messages sent in the same millisecond can come before the
  // result in this list, so the ones before it in the chat are those after it here (the gateway's own order).
  // Pages are read until the result and the messages before it are in hand, or none are left. The gateway's
  // cursors are opaque, so this follows nextCursor rather than building one. It stops early once a page has
  // gone past the result's time without it: the list is in time order, so it cannot come later.
  const before = new Date(new Date(message.sentAt).getTime() + 1).toISOString();
  const sentAt = new Date(message.sentAt).getTime();
  const items: Message[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await browserGateway.chatMessages(message.chatId, { before, limit: CONTEXT_PAGE_SIZE, ...(cursor ? { cursor } : {}) }).catch(() => null);
    if (!page) break;
    items.push(...page.items);
    const found = items.findIndex((item) => item.id === message.id);
    if (found >= 0 && items.length > found + CONTEXT_BEFORE) break;
    const last = items.at(-1);
    if (found < 0 && last && new Date(last.sentAt).getTime() < sentAt) break;
    if (!page.nextCursor || page.items.length === 0) break;
    cursor = page.nextCursor;
  }
  const at = items.findIndex((item) => item.id === message.id);
  if (at < 0) return [message];
  return [...items.slice(at + 1, at + 1 + CONTEXT_BEFORE).reverse(), message];
}

/** A message in its chat (the messages just before it, then it, ruled in ink); "Show in the chat" goes to it on Messages. */
/** A message result with its chat and the messages just before it, read when it is chosen. */
function SelectedMessageRead({ message }: { message: Message }) {
  const read = useQuery({ queryKey: gatewayKeys.searchContext(message.id), queryFn: () => selectedContext(message) });
  if (read.isError) return <LoadFailed error={read.error} onRetry={() => read.refetch()} />;
  if (!read.data) return <SkelModule title="What it says"><ConversationBody /></SkelModule>;
  return <SelectedMessage message={message} chat={read.data.chat} context={read.data.context} />;
}

function SelectedMessage({ message, chat, context }: { message: Message; chat: Chat | null; context: Message[] }) {
  const name = originLabel({ role: message.chatRole, chatName: message.chatName, isForwarded: message.isForwarded });
  return (
    <Module title="What it says">
      <div className="flex items-center gap-5 border-b border-line-soft p-5">
        <SourcePicture platform={message.platform} chat={chat ?? { id: message.chatId }} size="lg" />
        <div className="min-w-0">
          <p className="truncate text-[0.8125rem] font-bold">{message.chatName?.trim() || name}</p>
          <p className="num text-xs text-muted">{formatFull(message.sentAt)}</p>
        </div>
      </div>
      <div className="flex flex-col gap-3 bg-page p-5">
        {context.map((item) => (
          <MessageItem key={item.id} message={item} variant="bubble" highlighted={context.length > 1 && item.id === message.id} />
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5 border-t border-line-soft p-5">
        <Button asChild>
          <Link href={inChatHref(message)}>Show in the chat</Link>
        </Button>
        {message.job ? (
          <Button asChild>
            <Link href={jobHref(message.job.id)}>Open the job</Link>
          </Button>
        ) : null}
      </div>
    </Module>
  );
}

/** A job from a website or an alert email, with its post; "Open the job" goes to it on Jobs. */
function SelectedJob({ job, words }: { job: Job; words: string[] }) {
  const company = jobCompany(job);
  return (
    <Module title="What it says">
      <div className="flex flex-col gap-1.5 p-5">
        <div className="flex items-start gap-2">
          <p className="text-[1.125rem] leading-snug font-bold">{jobTitle(job)}</p>
          <span className="ml-auto shrink-0">
            <StatusBadge status={job.status} />
          </span>
        </div>
        <p className="inline-flex items-center gap-1 text-xs text-muted">
          <SourceIcon platform={job.post.platform} className="size-3" />
          {[company, sourceLabel(job)].filter(Boolean).join(' · ')}
          <span className="num">· {formatFull(job.post.sentAt)}</span>
        </p>
        {job.post.text ? (
          <ExpandableText lines={8} className="text-[0.8125rem] [overflow-wrap:anywhere]">
            <Marked text={job.post.text} words={words} />
          </ExpandableText>
        ) : null}
      </div>
      <div className="border-t border-line-soft p-5">
        <Button asChild>
          <Link href={jobHref(job.id)}>Open the job</Link>
        </Button>
      </div>
    </Module>
  );
}

/** In the shape of the page, so nothing jumps when the results arrive (RouteSkeleton). */
export function SearchLoading() {
  return <RouteSkeleton />;
}
