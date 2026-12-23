import { Suspense } from 'react';
import type { Metadata } from 'next';
import Loading from './loading';
import { JobsPageContent } from './jobs-page';

export const metadata: Metadata = { title: 'Jobs · Job gateway' };

/** The address is read in the browser too, so a switcher never waits for the server; the page's gateway data is read in the browser (JobsView). */
export default function JobsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <JobsPageContent />
    </Suspense>
  );
}
