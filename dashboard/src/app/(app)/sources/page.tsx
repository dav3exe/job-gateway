import { Suspense } from 'react';
import type { Metadata } from 'next';
import { SourcesLoading } from './sources-view';
import { SourcesPageContent } from './sources-page';

export const metadata: Metadata = { title: 'Sources · Job gateway' };

/** The address is read in the browser too, so a switcher never waits for the server; the sources are read in the browser (SourcesView). */
export default function SourcesPage() {
  return (
    <Suspense fallback={<SourcesLoading />}>
      <SourcesPageContent />
    </Suspense>
  );
}
