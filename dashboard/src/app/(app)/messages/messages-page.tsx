'use client';

import { z } from 'zod';
import { useAddress } from '@/hooks/use-address';
import { pagingParamsSchema, readPaging } from '@/lib/paging';
import { MessagesView } from './messages-view';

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

/** The messages page as its address says: which tab, page and item. Read in the browser, so a switcher never waits for the server. */
export function MessagesPageContent() {
  const parsed = paramsSchema.parse(useAddress());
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
