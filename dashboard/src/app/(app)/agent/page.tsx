import { Suspense } from 'react';
import type { Metadata } from 'next';
import { authMode } from '@/lib/env';
import { AgentLoading } from './agent-view';
import { AgentPageContent } from './agent-page';

export const metadata: Metadata = { title: 'Your agent · Job gateway' };

/** The address is read in the browser too, so a switcher never waits for the server; the page's gateway data is read in the browser (AgentView). */
export default function AgentPage() {
  return (
    <Suspense fallback={<AgentLoading />}>
      <AgentPageContent accounts={authMode() === 'accounts'} />
    </Suspense>
  );
}
