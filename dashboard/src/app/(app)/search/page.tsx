import { Suspense } from 'react';
import type { Metadata } from 'next';
import { z } from 'zod';
import { SearchLoading, SearchView } from './search-view';

export const metadata: Metadata = { title: 'Search · Job gateway' };

const paramsSchema = z.object({
  q: z.string().trim().max(300).optional().catch(undefined),
  app: z.enum(['whatsapp', 'telegram', 'web', 'email']).optional().catch(undefined),
  result: z.string().max(64).optional().catch(undefined),
});

async function SearchContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { q, app, result } = paramsSchema.parse(await searchParams);
  return <SearchView q={q} app={app} result={result} />;
}

/** The address is read on the server; the results are read in the browser (SearchView). */
export default function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<SearchLoading />}>
      <SearchContent searchParams={searchParams} />
    </Suspense>
  );
}
