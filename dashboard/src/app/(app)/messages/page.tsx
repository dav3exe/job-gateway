import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { MessageItem } from '@/components/message-item';
import { Module } from '@/components/module';
import { gateway } from '@/lib/gateway';

export const metadata: Metadata = { title: 'Messages · Job gateway' };

const VIEWS = [
  { key: 'notes', label: 'Your notes', params: { role: 'self', forwarded: 'false' } },
  { key: 'forwarded', label: 'Forwarded by you', params: { role: 'self', forwarded: 'true' } },
  { key: 'voice', label: 'Voice notes', params: { type: 'audio' } },
  { key: 'group', label: 'Groups', params: { role: 'job_source' } },
] as const;

const paramsSchema = z.object({
  view: z.enum(['notes', 'forwarded', 'voice', 'group']).catch('notes').default('notes'),
  cursor: z.string().max(300).optional().catch(undefined),
});

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { view, cursor } = paramsSchema.parse(await searchParams);
  const current = VIEWS.find((item) => item.key === view) ?? VIEWS[0];
  const page = await gateway.messages({ ...current.params, limit: 50, cursor });

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-2">
      <h1 className="sr-only">Messages</h1>
      <nav aria-label="Message views" className="flex flex-wrap gap-1">
        {VIEWS.map((item) => (
          <Link key={item.key} href={`/messages?view=${item.key}`} aria-current={view === item.key ? 'page' : undefined} className="filter-tab">
            {item.label}
          </Link>
        ))}
      </nav>
      <Module title={current.label}>
        {page.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No messages in this view yet.</p>
        ) : (
          page.items.map((message) => <MessageItem key={message.id} message={message} />)
        )}
      </Module>
      {page.nextCursor ? (
        <Link href={`/messages?view=${view}&cursor=${encodeURIComponent(page.nextCursor)}`} className="btn self-center">
          Older messages
        </Link>
      ) : null}
    </div>
  );
}
