import { Suspense } from 'react';
import type { Metadata } from 'next';
import { SearchLoading } from './search-view';
import { SearchPageContent } from './search-page';

export const metadata: Metadata = { title: 'Search · Job gateway' };

/** The address is read in the browser too, so a switcher never waits for the server; the results are read in the browser (SearchView). */
export default function SearchPage() {
  return (
    <Suspense fallback={<SearchLoading />}>
      <SearchPageContent />
    </Suspense>
  );
}
