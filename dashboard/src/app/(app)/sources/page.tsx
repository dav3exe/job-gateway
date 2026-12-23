import { Suspense } from 'react';
import type { Metadata } from 'next';
import { z } from 'zod';
import { parseSources } from '@/lib/sources';
import { SourcesLoading, SourcesView } from './sources-view';

export const metadata: Metadata = { title: 'Sources · Job gateway' };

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

async function SourcesContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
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

/** The address is read on the server; the sources are read in the browser (SourcesView). */
export default function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<SourcesLoading />}>
      <SourcesContent searchParams={searchParams} />
    </Suspense>
  );
}
