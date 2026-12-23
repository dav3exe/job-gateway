import { Suspense } from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { instructionsHref } from '@/lib/agent-pages';
import { isSetupHidden } from '@/lib/setup-hidden';
import Loading from '../loading';
import { GatewayView } from './gateway-view';

export const metadata: Metadata = { title: 'Gateway · Job gateway' };

async function GatewayContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, setupHidden] = await Promise.all([searchParams, isSetupHidden()]);
  // The instructions moved to the Agent page (23 Dec 2026); links and bookmarks from before still find them.
  if (typeof params.for === 'string') redirect(instructionsHref(params.for));
  return <GatewayView setupHidden={setupHidden} />;
}

/** The address and this browser's setup cookie are read on the server; the gateway is read in the browser (GatewayView). */
export default function GatewayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <GatewayContent searchParams={searchParams} />
    </Suspense>
  );
}
