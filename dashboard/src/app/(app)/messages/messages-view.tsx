'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect } from 'react';
import { ArrowLeft, Layers, Mic, Search, Smartphone, Users } from 'lucide-react';
import { LoadFailed } from '@/components/load-failed';
import { MessageItem, TYPE_LABELS } from '@/components/message-item';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { Pager } from '@/components/pager';
import { SourcePicture } from '@/components/source-picture';
import { TabRow } from '@/components/tab-row';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConversationBody, RouteSkeleton } from '@/components/page-skeletons';
import { SkelModule, SkelRows } from '@/components/skeleton';
import { GatewayError } from '@/lib/gateway-core';
import { browserGateway } from '@/lib/gateway-browser';
import { formatDay, formatWhen } from '@/lib/format';
import { newerPage, olderPage, pageNumber, setPaging, type Paging } from '@/lib/paging';
import { selfChatName } from '@/lib/job-view';
import { gatewayKeys } from '@/lib/query-keys';
import type { Chat, Message } from '@/schemas/gateway.schema';

/** Each filter leads with its icon, like the Search and Sources tabs (Tolu, 11 Dec 2026). */
const FILTERS = [
  { key: 'all', label: 'All', icon: Layers },
  { key: 'groups', label: 'Groups', icon: Users },
  { key: 'yours', label: 'Yours', icon: Smartphone },
  { key: 'voice', label: 'Voice', icon: Mic },
] as const;
export type Filter = (typeof FILTERS)[number]['key'];

/** How many chats the list shows; "Find a chat" reaches the rest. */
const CHAT_LIMIT = 100;
/** How many voice notes the Voice filter lists, newest first. */
const VOICE_LIMIT = 50;
/** Messages per page of a conversation. */
const PAGE_SIZE = 30;
/** How many older pages are read to find a message linked to by id (from Search or a voice note) before giving up. */
const FIND_PAGES = 10;
/** In the paging, the start of the page that ends at a linked message's sent time (not a gateway cursor). */
const AT_PAGE = '.';

interface Place {
  filter: Filter;
  q?: string | undefined;
  chat?: string | undefined;
  message?: string | undefined;
  /** The linked message's sent time (optional; see `at` in the address). */
  at?: string | undefined;
  paging?: Paging;
  /** Where the Voice list is (kept while a note's chat is open). */
  voice?: Paging | undefined;
}

/** Every state of the page lives in its address, so the minute refresh and the back button keep it. */
function messagesHref({ filter, q, chat, message, at, paging, voice }: Place): string {
  const params = new URLSearchParams();
  if (filter !== 'all') params.set('filter', filter);
  if (q) params.set('q', q);
  if (chat) params.set('chat', chat);
  if (message) params.set('message', message);
  if (message && at) params.set('at', at);
  if (paging) setPaging(params, paging);
  if (voice) {
    const own = new URLSearchParams();
    setPaging(own, voice);
    for (const [key, value] of own) params.set(`v${key}`, value);
  }
  const text = params.toString();
  return `/messages${text ? `?${text}` : ''}${message ? `#msg-${message}` : ''}`;
}

const asPlatform = (platform: string): 'whatsapp' | 'telegram' => (platform === 'telegram' ? 'telegram' : 'whatsapp');

/** What kind of chat it is, in words: "WhatsApp group", "Telegram channel", "Your notes". */
function chatKind(chat: Chat): string {
  const app = chat.platform === 'telegram' ? 'Telegram' : 'WhatsApp';
  if (chat.role === 'self') return `${app} · your notes`;
  const kind = chat.type === 'group' ? 'group' : chat.type === 'channel' ? 'channel' : 'chat';
  return `${app} ${kind}`;
}

function chatName(chat: Pick<Chat, 'name' | 'role' | 'platform'>): string {
  return chat.role === 'self' ? selfChatName(chat) : chat.name?.trim() || 'Unnamed chat';
}

/** The chat list's second line: who sent the newest message and its first words, or its kind when it has no text. */
function previewOf(last: NonNullable<Chat['lastMessage']>): string {
  const words = last.preview?.trim() || TYPE_LABELS[last.type] || 'Message';
  const lead = [last.fromMe ? 'You' : last.senderName?.trim(), last.isForwarded ? 'Forwarded' : null].filter(Boolean).join(', ');
  return lead ? `${lead}: ${words}` : words;
}

/** Where the page is, parsed from its address on the server (page.tsx). */
export interface MessagesAddress {
  filter: Filter;
  q: string | undefined;
  chat: string | undefined;
  message: string | undefined;
  at: string | undefined;
  paging: Paging;
  /** The Voice list's own paging; only on the Voice filter. */
  voicePaging: Paging | undefined;
}

/** The Messages page, read from the gateway in the browser (H4). */
export function MessagesView({ address: parsed }: { address: MessagesAddress }) {
  const { filter, q, voicePaging } = parsed;
  const isVoice = filter === 'voice';
  // On Voice, the watched chats are read too, only for their pictures beside the notes.
  const chatParams = isVoice
    ? { monitored: true, sort: 'recent' as const, limit: CHAT_LIMIT }
    : {
        monitored: true,
        sort: 'recent' as const,
        limit: CHAT_LIMIT,
        ...(filter === 'groups' ? { type: 'group,channel' } : {}),
        ...(filter === 'yours' ? { role: 'self' } : {}),
        ...(q ? { q } : {}),
      };
  const voiceParams = { type: 'audio', limit: VOICE_LIMIT, ...(voicePaging?.cursor ? { cursor: voicePaging.cursor } : {}) };
  const chatQuery = useQuery({ queryKey: gatewayKeys.chatList(chatParams), queryFn: () => browserGateway.chats(chatParams), placeholderData: keepPreviousData });
  const voiceQuery = useQuery({
    queryKey: gatewayKeys.messageList(voiceParams),
    queryFn: () => browserGateway.messages(voiceParams),
    enabled: isVoice,
    placeholderData: keepPreviousData,
  });
  const failed = chatQuery.isError ? chatQuery.error : voiceQuery.isError ? voiceQuery.error : null;
  if (failed) return <LoadFailed error={failed} onRetry={() => Promise.all([chatQuery.refetch(), isVoice ? voiceQuery.refetch() : null])} />;
  const chatPage = chatQuery.data;
  const voicePage = isVoice ? voiceQuery.data : null;
  if (!chatPage) return <MessagesLoading />;
  // The rest of the page stays while the voice notes are read for the first time.
  const voiceComing = isVoice && !voicePage;

  // The chat to read: the one in the address, else (on a laptop or wider) the newest in the list.
  const chats = chatPage.items;
  const voiceNotes = voicePage?.items ?? [];
  const firstId = isVoice ? voiceNotes[0]?.chatId : chats[0]?.id;
  const chatId = parsed.chat ?? firstId;
  const chosen = parsed.chat !== undefined;
  const place = { filter, q, voice: voicePaging };

  return (
    <div className="page-shell flex flex-col">
      {/* With a chat open below 1024 px the conversation is the whole view: the page title stays for screen
          readers but gives its room to the messages, so Back is the first thing at the top. */}
      <div className={chosen ? 'max-lg:sr-only' : undefined}>
        <PageHeader title="Messages">
          <p>The chats you watch, with flyers and voice notes written out for you.</p>
        </PageHeader>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]">
        {/* On phones the list and the conversation are two views: the list until a chat is chosen. */}
        <div className={chosen ? 'hidden lg:block' : ''}>
          <Module title={isVoice ? 'Voice notes' : 'Chats'}>
            <div className="flex flex-col gap-2.5 border-b border-line-soft px-5 py-3.5">
              <TabRow
                label="Which chats"
                tabs={FILTERS.map((item) => ({
                  key: item.key,
                  href: messagesHref({ filter: item.key, q: item.key === 'voice' ? undefined : q }),
                  current: filter === item.key,
                  icon: <item.icon aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />,
                  label: item.label,
                }))}
              />
              {isVoice ? null : (
                <form action="/messages" role="search" className="flex gap-1.5">
                  {filter !== 'all' ? <input type="hidden" name="filter" value={filter} /> : null}
                  <label htmlFor="find-chat" className="sr-only">
                    Find a chat
                  </label>
                  <Input id="find-chat" name="q" type="search" defaultValue={q ?? ''} placeholder="Find a chat" className="min-w-0 flex-1" />
                  <Button type="submit" size="icon" aria-label="Find">
                    <Search aria-hidden className="size-4" strokeWidth={1.75} />
                  </Button>
                </form>
              )}
            </div>
            {voiceComing ? (
              <SkelRows count={7} badge={false} />
            ) : isVoice ? (
              <VoiceList notes={voiceNotes} chats={chats} nextCursor={voicePage?.nextCursor ?? null} paging={voicePaging ?? { trail: [] }} selectedId={parsed.message} filter={filter} />
            ) : (
              <ChatList chats={chats} total={chatPage.total ?? null} selectedId={chatId} place={place} />
            )}
          </Module>
        </div>
        <div className={chosen ? '' : 'hidden lg:block'}>
          {chatId ? (
            <Conversation
              key={chatId}
              chatId={chatId}
              listed={chats.find((chat) => chat.id === chatId) ?? null}
              messageId={parsed.message ?? (isVoice && !chosen ? voiceNotes[0]?.id : undefined)}
              asked={parsed.message !== undefined}
              sentAt={parsed.message ? parsed.at : isVoice && !chosen ? voiceNotes[0]?.sentAt : undefined}
              paging={parsed.paging}
              place={place}
            />
          ) : (
            <Module title="Conversation">
              {voiceComing ? <SkelRows count={5} badge={false} /> : <p className="px-5 py-4 text-[0.8125rem] text-muted">Choose a chat on the left to read it here.</p>}
            </Module>
          )}
        </div>
      </div>
    </div>
  );
}

function ChatList({ chats, total, selectedId, place }: { chats: Chat[]; total: number | null; selectedId: string | undefined; place: { filter: Filter; q?: string | undefined } }) {
  if (chats.length === 0) {
    return (
      <p className="px-5 py-4 text-[0.8125rem] text-muted">
        {place.q ? (
          <>No watched chat has &ldquo;{place.q}&rdquo; in its name. </>
        ) : place.filter === 'yours' ? (
          <>None of your own chats are set up yet. What you send to yourself on WhatsApp or Telegram shows here. </>
        ) : (
          <>No messages here yet. They appear here as soon as you watch a chat. </>
        )}
        <Link href="/sources#chats" className="underline">
          Choose chats to watch
        </Link>
      </p>
    );
  }
  return (
    <>
      <ul aria-label="Chats, newest message first">
        {chats.map((chat) => (
          <li key={chat.id}>
            <Link
              href={messagesHref({ ...place, chat: chat.id })}
              aria-current={chat.id === selectedId ? 'true' : undefined}
              className="row-link grid-cols-[auto_minmax(0,1fr)] items-center"
            >
              <SourcePicture platform={asPlatform(chat.platform)} chat={chat} />
              <span className="min-w-0">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[0.8125rem] font-bold">{chatName(chat)}</span>
                  {chat.lastMessage ? (
                    <time dateTime={chat.lastMessage.sentAt} className="num ml-auto shrink-0 text-[0.6875rem] text-muted">
                      {formatWhen(chat.lastMessage.sentAt)}
                    </time>
                  ) : null}
                </span>
                <span className="block truncate text-xs text-muted">{chat.lastMessage ? previewOf(chat.lastMessage) : chatKind(chat)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {total !== null && total > chats.length ? (
        <p className="num px-5 py-3 text-xs text-muted">
          The {chats.length} chats with the newest messages, of {total}. Find a chat to reach the others.
        </p>
      ) : null}
    </>
  );
}

function VoiceList({
  notes,
  chats,
  nextCursor,
  paging,
  selectedId,
  filter,
}: {
  notes: Message[];
  chats: Chat[];
  nextCursor: string | null;
  paging: Paging;
  selectedId: string | undefined;
  filter: Filter;
}) {
  const current = selectedId ?? notes[0]?.id;
  const newer = newerPage(paging);
  const pager = (
    <Pager
      label="Voice note pages"
      page={pageNumber(paging)}
      newerHref={newer ? messagesHref({ filter, voice: newer }) : null}
      olderHref={nextCursor ? messagesHref({ filter, voice: olderPage(paging, nextCursor) }) : null}
    />
  );
  if (notes.length === 0) {
    // An older page can come back empty (its notes' chat was unwatched); Newer still leads back.
    return paging.cursor ? (
      <>
        <p className="px-5 py-4 text-[0.8125rem] text-muted">No more voice notes on this page.</p>
        {pager}
      </>
    ) : (
      <p className="px-5 py-4 text-[0.8125rem] text-muted">
        No voice notes yet. Voice notes sent in the chats you watch appear here, with what was said written out for you.{' '}
        <Link href="/sources#chats" className="underline">
          Choose chats to watch
        </Link>
      </p>
    );
  }
  return (
    <>
      <ul aria-label="Voice notes, newest first">
        {notes.map((note) => (
          <li key={note.id}>
            <Link
              href={messagesHref({ filter, chat: note.chatId, message: note.id, at: note.sentAt, voice: paging })}
              aria-current={note.id === current ? 'true' : undefined}
              className="row-link grid-cols-[auto_minmax(0,1fr)] items-center"
            >
              <SourcePicture platform={note.platform} chat={chats.find((chat) => chat.id === note.chatId) ?? { id: note.chatId }} />
              <span className="min-w-0">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[0.8125rem] font-bold">{chatName({ name: note.chatName ?? null, role: note.chatRole, platform: note.platform })}</span>
                  <time dateTime={note.sentAt} className="num ml-auto shrink-0 text-[0.6875rem] text-muted">
                    {formatWhen(note.sentAt)}
                  </time>
                </span>
                <span className="block truncate text-xs text-muted">{note.fromMe ? 'You: ' : ''}
                  {note.transcript?.trim() || 'Voice note, not written out yet'}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {pager}
    </>
  );
}

/**
 * One chat as a conversation: oldest at the top, newest at the foot, a line for each day. A linked message
 * opens on the page that ends at it when the link gives its sent time (`at`), however old it is; without the
 * time it is looked for on the newest pages, so a link from Search or a voice note lands on it.
 */
type ConversationRead =
  | { found: true; chat: Chat | null; page: { items: Message[]; nextCursor: string | null }; paging: Paging }
  | { found: false; chat: Chat | null; unwatched: boolean };

/**
 * Reads one chat's page for the conversation, in one go because each read depends on the last: a linked
 * message opens on the page that ends at it when the link gives its sent time (`at`), however old it is;
 * without the time it is looked for on the newest pages, so a link from Search or a voice note lands on it.
 */
async function readConversation(chatId: string, listed: Chat | null, messageId: string | undefined, sentAt: string | undefined, asked: Paging): Promise<ConversationRead> {
  const chat = listed ?? (await browserGateway.chat(chatId).catch(() => null));
  let paging = asked;
  // An old link can name a chat that was removed (the gateway answers 404) or is no longer watched (no messages are readable).
  // A linked message's page (the page that ends at its sent time) has no gateway cursor, so the paging
  // keeps it as AT_PAGE and the links carry the time; this reads either kind of page start.
  const atTime = sentAt ? new Date(new Date(sentAt).getTime() + 1).toISOString() : undefined;
  if (paging.cursor === AT_PAGE && !atTime) paging = { trail: [] };
  const start = paging;
  // Pages after it keep the time as well (the gateway's cursor already lies before it; this only makes it explicit).
  const fromLink = Boolean(atTime) && [paging.cursor, ...paging.trail].includes(AT_PAGE);
  const startOf = (cursor: string | undefined) =>
    cursor === AT_PAGE ? { before: atTime } : cursor ? { cursor, ...(fromLink ? { before: atTime } : {}) } : {};
  const first = await browserGateway.chatMessages(chatId, { limit: PAGE_SIZE, ...startOf(paging.cursor) }).catch((error: unknown) => {
    if (error instanceof GatewayError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  });
  if (!first || chat?.monitored === false) return { found: false, chat, unwatched: Boolean(first) };
  let page = first;
  const holds = (items: Message[]) => messageId !== undefined && items.some((item) => item.id === messageId);
  // With its sent time, read the page that ends at the message (newest first, up to just after it). It
  // counts as an older page: Newer goes back to the newest messages. Many messages can share its time and
  // come before it in this order, so later pages are read while they are still at that time, up to
  // FIND_PAGES in all (the same bound as the lookup without a time, so one link costs at most that many
  // reads). The pages passed on the way are not kept in the paging, so the address stays short: Newer
  // from the message's page goes back to the page that ends at its time, then to the newest messages.
  const timed = Boolean(messageId && sentAt && atTime && !paging.cursor && !holds(page.items));
  if (messageId && sentAt && atTime && timed) {
    const time = new Date(sentAt).getTime();
    let found: Paging = { cursor: AT_PAGE, trail: [''] };
    let around = await browserGateway.chatMessages(chatId, { limit: PAGE_SIZE, before: atTime }).catch(() => null);
    for (let read = 1; around && !holds(around.items) && around.nextCursor && read < FIND_PAGES; read += 1) {
      const last = around.items.at(-1);
      if (!last || new Date(last.sentAt).getTime() < time) break;
      found = { cursor: around.nextCursor, trail: ['', AT_PAGE] };
      around = await browserGateway.chatMessages(chatId, { limit: PAGE_SIZE, cursor: around.nextCursor, before: atTime }).catch(() => null);
    }
    if (around && holds(around.items)) {
      page = around;
      paging = found;
    }
  }
  // Without a time, look through the newest pages instead. Not after a timed lookup: where the message is
  // is known then, so the newest pages cannot hold it, and one link stays within FIND_PAGES reads.
  if (messageId && !timed && !paging.cursor && !holds(page.items)) {
    for (let tries = 1; tries < FIND_PAGES && page.nextCursor && !page.items.some((item) => item.id === messageId); tries += 1) {
      const cursor = page.nextCursor;
      const older = await browserGateway.chatMessages(chatId, { limit: PAGE_SIZE, cursor }).catch(() => null);
      if (!older) break;
      paging = olderPage(paging, cursor);
      page = older;
    }
    // Not found (too far back, or a page could not be read): open the chat at its newest page as usual.
    if (!holds(page.items)) {
      page = first;
      paging = start;
    }
  }
  // Only this chat's messages are shown as its conversation.
  page = { ...page, items: page.items.filter((item) => item.chatId === chatId) };

  return { found: true, chat, page, paging };
}

/** Scrolls the conversation's own box to a message, and leaves the page where it is. */
function ShowInConversation({ id }: { id: string }) {
  useEffect(() => {
    const message = document.getElementById(id);
    const box = message?.closest('[data-conversation]');
    if (message && box) box.scrollBy({ top: message.getBoundingClientRect().top - box.getBoundingClientRect().top, behavior: 'instant' });
  }, [id]);
  return null;
}

/** One chat as a conversation: oldest at the top, newest at the foot, a line for each day. */
function Conversation({
  chatId,
  listed,
  messageId,
  sentAt,
  asked: linkedTo,
  paging: asked,
  place,
}: {
  chatId: string;
  listed: Chat | null;
  messageId: string | undefined;
  sentAt: string | undefined;
  /** The address names the message. Otherwise it is only the first voice note, shown because Voice was pressed. */
  asked: boolean;
  paging: Paging;
  place: { filter: Filter; q?: string | undefined };
}) {
  const query = useQuery({
    queryKey: gatewayKeys.conversation(chatId, { messageId, sentAt, cursor: asked.cursor, trail: asked.trail.join(',') }),
    queryFn: () => readConversation(chatId, listed, messageId, sentAt, asked),
    placeholderData: keepPreviousData,
  });
  if (query.isError) return <LoadFailed error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <SkelModule title="Conversation"><ConversationBody /></SkelModule>;
  const read = query.data;
  const { chat } = read;
  if (!read.found) {
    return (
      <Module title={chat ? chatName(chat) : 'Chat not found'}>
        <p className="px-5 py-4 text-[0.8125rem] text-muted">
          {read.unwatched ? 'You do not watch this chat any more, so its messages are not shown. ' : 'This chat is not on this gateway any more. '}
          <Link href={messagesHref(place)} className="underline">
            Back to your chats
          </Link>
        </p>
      </Module>
    );
  }
  const { page, paging } = read;
  const name = chat ? chatName(chat) : 'Chat';
  // Pages reached from a linked message keep its id and time in their links, so Newer can rebuild the
  // linked message's page; the newest page drops them.
  const linked = [paging.cursor, ...paging.trail].includes(AT_PAGE);
  const here = (at: Paging) =>
    messagesHref({ ...place, chat: chatId, paging: at, ...(linked && at.cursor ? { message: messageId, at: sentAt } : {}) });
  const newer = newerPage(paging);
  const days = groupByDay([...page.items].reverse());

  return (
    <div className="flex flex-col gap-2">
      {/* Phones and tablets show the conversation alone: going back to the chats is its own row at the top,
          a large arrow over a 44 px target with a short word (Tolu, 11 Dec 2026), not squeezed beside the picture. */}
      <Link
        href={messagesHref(place)}
        aria-label="Back to all chats"
        className="-ml-1.5 inline-flex min-h-11 items-center gap-1 self-start pr-2 pl-1 text-xs font-bold text-ink no-underline hover:underline lg:hidden"
      >
        <ArrowLeft aria-hidden className="size-6" strokeWidth={1.75} />
        Back
      </Link>
    <Module title={name} action={{ href: '/sources#chats', label: 'Chat settings' }}>
      <div className="flex items-center gap-3 border-b border-line-soft px-5 py-3">
        {chat ? <SourcePicture platform={asPlatform(chat.platform)} chat={chat} size="lg" /> : null}
        <div className="min-w-0 text-xs text-muted">
          {chat ? <p>{chatKind(chat)}</p> : null}
          {chat ? (
            <p className="num">
              {chat.messageCount} message{chat.messageCount === 1 ? '' : 's'} kept
              {chat.jobCount > 0 ? `, ${String(chat.jobCount)} job${chat.jobCount === 1 ? '' : 's'} found here` : ''}
            </p>
          ) : null}
        </div>
      </div>
      <Pager
        label="Conversation pages"
        page={pageNumber(paging)}
        newerHref={newer ? here(newer) : null}
        olderHref={page.nextCursor ? here(olderPage(paging, page.nextCursor)) : null}
      />
      {page.items.length === 0 ? (
        <p className="px-5 py-4 text-[0.8125rem] text-muted">No messages in this chat yet. New messages appear here as they arrive; older ones were sent before you started watching it.</p>
      ) : (
        // Reversed column: the conversation opens scrolled to its newest message, as chat apps do.
        // Focusable so the keyboard can scroll it.
        <div data-conversation tabIndex={0} aria-label={`Messages in ${name}`} className="flex max-h-[max(22rem,calc(100dvh-21rem))] flex-col-reverse overflow-y-auto bg-page focus-visible:-outline-offset-2">
        {/* The page grey behind the bubbles, as in the mockup, so the conversation reads as a chat, not a list. */}
        <ol aria-label={`Messages in ${name}, oldest first`} className="flex flex-col gap-3 p-3 sm:p-5">
          {days.map((day) => (
            <li key={day.label} className="flex flex-col gap-3">
              <h3 className="self-center px-2 py-0.5 text-[0.6875rem] font-medium text-muted">
                {day.label}
              </h3>
              {day.messages.map((message) => (
                <MessageItem key={message.id} message={message} variant="bubble" highlighted={message.id === messageId} />
              ))}
            </li>
          ))}
        </ol>
        </div>
      )}
      {/* The linked message is scrolled to once it is here, whether or not the address ends in #msg-…. One nobody asked
          for is brought into view inside the conversation only: pressing a tab never moves the page. */}
      {!messageId || !page.items.some((item) => item.id === messageId) ? null : linkedTo ? (
        <ScrollToHash id={`msg-${messageId}`} changeKey={`${chatId}-${messageId}`} always />
      ) : (
        <ShowInConversation id={`msg-${messageId}`} />
      )}
    </Module>
    </div>
  );
}

function groupByDay(messages: Message[]): { label: string; messages: Message[] }[] {
  const now = new Date();
  const days: { label: string; messages: Message[] }[] = [];
  for (const message of messages) {
    const label = formatDay(message.sentAt, now);
    const last = days.at(-1);
    if (last?.label === label) last.messages.push(message);
    else days.push({ label, messages: [message] });
  }
  return days;
}

/** In the shape of the two panes, so nothing jumps when the chats arrive (RouteSkeleton). */
export function MessagesLoading() {
  return <RouteSkeleton />;
}
