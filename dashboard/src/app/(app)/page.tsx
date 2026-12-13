import { Suspense } from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { dismissedNeedsYou } from '@/lib/needs-you';
import { HomeView } from './home-view';
import { TILES } from './home-tiles';
import Loading from './loading';

export const metadata: Metadata = { title: 'Home · Job gateway' };

async function HomeContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, one);
  }
  const askedShow = params.get('show');
  params.delete('show');
  if (params.size > 0) redirect(`/jobs?${params.toString()}`);
  const chosen = TILES.find((tile) => tile.status === askedShow)?.status ?? null;
  return <HomeView asked={chosen} dismissed={[...(await dismissedNeedsYou())]} />;
}

/**
 * Home: what changed, what needs you, and the newest jobs and decisions; before the first job, the
 * setup steps instead. `show` (a count tile's status) is Home's own; anything else is the old Jobs page's
 * address (bookmarks, the Jobs page before it moved), so it is sent to /jobs with the same address.
 * The gateway data is read in the browser (HomeView).
 */
export default function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <HomeContent searchParams={searchParams} />
    </Suspense>
  );
}
