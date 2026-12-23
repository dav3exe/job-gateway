'use client';

import { z } from 'zod';
import { useAddress } from '@/hooks/use-address';
import { parseSources } from '@/lib/sources';
import { SourcesView } from './sources-view';

const paramsSchema = z.object({
  /** Which kind of source is shown; Chats when absent. */
  tab: z.enum(['chats', 'sites', 'inboxes']).optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  app: z.string().max(60).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
  /** The page of the Watching list. */
  watching: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
  /**
   * All chats past its first batch (a list longer than the safe limit): where groups and channels go on
   * (cursors the gateway gave), or "end" for a list that had no more. Absent: the first batch.
   */
  groupsFrom: z.string().max(500).optional().catch(undefined),
  channelsFrom: z.string().max(500).optional().catch(undefined),
  /** Job sites filter: those that need you (late, not searched yet, needs you) or the paused ones. */
  sites: z.enum(['attention', 'paused']).optional().catch(undefined),
});

/** The sources page as its address says: which tab, page and item. Read in the browser, so a switcher never waits for the server. */
export function SourcesPageContent() {
  const parsed = paramsSchema.parse(useAddress());
  return (
    <SourcesView
      address={{
        tab: parsed.tab,
        q: parsed.q,
        apps: parseSources(parsed.app, ['whatsapp', 'telegram'] as const),
        page: parsed.page,
        watching: parsed.watching,
        groupsFrom: parsed.groupsFrom,
        channelsFrom: parsed.channelsFrom,
        sites: parsed.sites,
      }}
    />
  );
}
