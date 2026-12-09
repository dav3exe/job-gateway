import { Suspense } from 'react';
import Loading from '../loading';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { MessageItem } from '@/components/message-item';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { parseSources } from '@/lib/sources';
import { Pager } from '@/components/pager';
import { newerPage, olderPage, pagingParamsSchema, readPaging, setPaging, type Paging } from '@/lib/paging';
import { Module } from '@/components/module';
import { gateway } from '@/lib/gateway';

export const metadata: Metadata = { title: 'Messages · Job gateway' };

const VIEWS = [
  { key: 'notes', label: 'Your notes', params: { role: 'self', forwarded: 'false' } },
  { key: 'forwarded', label: 'Forwarded by you', params: { role: 'self', forwarded: 'true' } },
  { key: 'voice', label: 'Voice notes', params: { type: 'audio' } },
  { key: 'group', label: 'Groups and channels', params: { role: 'job_source' } },
] as const;

const paramsSchema = z.object({
  view: z.enum(['notes', 'forwarded', 'voice', 'group']).catch('notes').default('notes'),
  ...pagingParamsSchema,
  from: z.string().max(60).optional().catch(undefined),
});

async function MessagesContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { view } = parsed;
  const from = parseSources(parsed.from, ['whatsapp', 'telegram'] as const).join(',');
  const paging = readPaging(parsed);
  const viewHref = (key: string, app: string = from, at: Paging = { trail: [] }) => {
    const params = new URLSearchParams({ view: key });
    if (app) params.set('from', app);
    setPaging(params, at);
    return `/messages?${params.toString()}`;
  };
  const current = VIEWS.find((item) => item.key === view) ?? VIEWS[0];
  const page = await gateway.messages({ ...current.params, limit: 20, ...(paging.cursor ? { cursor: paging.cursor } : {}), ...(from ? { platform: from } : {}) });

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-2">
      <h1 className="sr-only">Messages</h1>
      <nav aria-label="Message views" className="flex flex-wrap gap-1">
        {VIEWS.map((item) => (
          <Link key={item.key} href={viewHref(item.key)} aria-current={view === item.key ? 'page' : undefined} className="filter-tab">
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="max-w-xs">
        <SourceMultiSelect options={['whatsapp', 'telegram']} selected={parseSources(from, ['whatsapp', 'telegram'] as const)} name="from" mode="navigate" />
      </div>
      <Module title={current.label}>
        {page.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">
            No messages in this view yet. Messages from the WhatsApp and Telegram chats you watch appear here, with image text and voice notes read for you.{' '}
            <Link href="/sources#chats" className="underline underline-offset-2">Choose chats to watch</Link>
          </p>
        ) : (
          page.items.map((message) => <MessageItem key={message.id} message={message} />)
        )}
      </Module>
      <Pager
        label="Message pages"
        page={paging.trail.length + 1}
        newerHref={(() => {
          const newer = newerPage(paging);
          return newer ? viewHref(view, from, newer) : null;
        })()}
        olderHref={page.nextCursor ? viewHref(view, from, olderPage(paging, page.nextCursor)) : null}
      />
    </div>
  );
}

/**
 * The page frame shows at once; its gateway data streams in behind this boundary, so changing a
 * filter or page shows the skeleton instead of waiting with nothing on screen.
 */
export default function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <MessagesContent searchParams={searchParams} />
    </Suspense>
  );
}
