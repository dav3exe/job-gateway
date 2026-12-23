'use client';

import { z } from 'zod';
import { useAddress } from '@/hooks/use-address';
import { SearchView } from './search-view';

const paramsSchema = z.object({
  q: z.string().trim().max(300).optional().catch(undefined),
  app: z.enum(['whatsapp', 'telegram', 'web', 'email']).optional().catch(undefined),
  result: z.string().max(64).optional().catch(undefined),
});

/** The search page as its address says: which tab, page and item. Read in the browser, so a switcher never waits for the server. */
export function SearchPageContent() {
  const { q, app, result } = paramsSchema.parse(useAddress());
  return <SearchView q={q} app={app} result={result} />;
}
