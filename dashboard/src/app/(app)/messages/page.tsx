import { Suspense } from 'react';
import type { Metadata } from 'next';
import { z } from 'zod';
import { pagingParamsSchema, readPaging } from '@/lib/paging';
import { MessagesLoading, MessagesView } from './messages-view';

export const metadata: Metadata = { title: 'Messages · Job gateway' };

const paramsSchema = z.object({
  filter: z.enum(['all', 'groups', 'yours', 'voice']).catch('all').default('all'),
  q: z.string().trim().max(100).optional().catch(undefined),
  // Ids only (letters, digits, - and _), so a value can never reach another gateway route.
  chat: z.string().regex(/^[\w-]{1,64}$/).optional().catch(undefined),
  message: z.string().regex(/^[\w-]{1,64}$/).optional().catch(undefined),
  /** When the linked message was sent, so a message of any age opens without scanning from the newest. */
  at: z.iso.datetime({ offset: true }).optional().catch(undefined),
  ...pagingParamsSchema,
  /** The Voice list's own paging, apart from the conversation's (same format as cursor and trail). */
  vcursor: pagingParamsSchema.cursor,
  vtrail: pagingParamsSchema.trail,
});

async function MessagesContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  return (
    <MessagesView
      address={{
        filter: parsed.filter,
        q: parsed.q,
        chat: parsed.chat,
        message: parsed.message,
        at: parsed.at,
        paging: readPaging(parsed),
        voicePaging: parsed.filter === 'voice' ? readPaging({ cursor: parsed.vcursor, trail: parsed.vtrail }) : undefined,
      }}
    />
  );
}

/** The address is read on the server; the chats and messages are read in the browser (MessagesView). */
export default function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<MessagesLoading />}>
      <MessagesContent searchParams={searchParams} />
    </Suspense>
  );
}
