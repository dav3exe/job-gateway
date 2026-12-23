'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { LoadFailed } from '@/components/load-failed';
import { RouteSkeleton } from '@/components/page-skeletons';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { isUnfilled, needsText } from '@/lib/profile';
import { gatewayKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import type { Profile } from '@/schemas/profile.schema';
import { AgentChanges } from './agent-changes';
import { CheckProfile } from './check-profile';
import { ContactDetails } from './contact-details';
import { Documents } from './documents';
import { Experience } from './experience';
import { FirstVisit, type StartWith } from './first-visit';

/** Facts about the owner that agents use to fill in applications. Until something is in it, how to have the agent fill it in. */
export function ProfileView() {
  // An agent may be filling it in while the owner looks.
  const query = useQuery({ queryKey: gatewayKeys.profile(), queryFn: () => browserGateway.profile(), refetchInterval: 15_000 });
  const [startWith, setStartWith] = useState<StartWith | null>(null);
  // An app from before profiles has no such page to read.
  if (query.error instanceof GatewayError && query.error.status === 404) {
    return (
      <section className="module mx-auto mt-6 max-w-xl" aria-labelledby="old-app-heading">
        <h1 id="old-app-heading" className="module-head">
          Update the app to add your profile
        </h1>
        <div className="flex flex-col items-start gap-3 px-5 py-4 text-[0.8125rem]">
          <p>Your profile needs a newer Job Gateway app. Open the app on this computer, find Updates and press Check now. Then come back to this page.</p>
          <Link href="/" className="font-medium underline">
            Back to Home
          </Link>
        </div>
      </section>
    );
  }
  if (query.isError) return <LoadFailed error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <RouteSkeleton />;
  const profile = query.data;
  const first = isUnfilled(profile) && startWith === null;
  return (
    <div className={cn('page-shell flex flex-col', first && 'is-narrow')}>
      <header className="pb-1">
        <Link href="/" className="inline-flex min-h-8 items-center gap-1 text-[0.8125rem] text-muted no-underline hover:text-ink hover:underline">
          <ChevronLeft aria-hidden className="size-4" strokeWidth={1.5} />
          Home
        </Link>
        <h1 className="mt-1 text-[1.75rem] leading-[1.15] font-bold tracking-[-0.02em] sm:text-[2.125rem]">Your profile</h1>
        <p className="mt-1.5 max-w-2xl text-base text-muted">Your agent uses these details to fill in applications. Change them here, or just tell your agent.</p>
      </header>
      {first ? <FirstVisit profile={profile} onStart={setStartWith} /> : <Filled profile={profile} startWith={startWith} />}
      <p className="max-w-[80ch] text-xs text-muted">
        Kept on this computer. Your AI agents can read and change it, and what they read goes to the company that runs them. Don&apos;t add passwords, card or ID numbers. To say which jobs you want, use{' '}
        <Link href="/agent?view=instructions#instructions" className="text-ink underline">your instructions</Link>.
      </p>
    </div>
  );
}

function Filled({ profile, startWith }: { profile: Profile; startWith: StartWith | null }) {
  return (
    <div className="flex flex-col gap-4">
      {profile.missing.length > 0 ? (
        <section aria-label="What your profile needs" className="module needs-owner px-5 py-4">
          <p className="text-[0.9375rem] font-bold">Your profile still needs {needsText(profile.missing)}.</p>
          <p className="text-[0.8125rem] text-muted">Everything else is optional.</p>
        </section>
      ) : (
        <CheckProfile needsCheck={profile.needsCheck} />
      )}
      {profile.needsCheck ? null : <AgentChanges />}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <ContactDetails profile={profile.profile} startEditing={startWith === 'contact'} className="lg:col-span-5" />
        <Experience profile={profile.profile} startOpen={startWith === 'experience'} className="lg:col-span-7" />
      </div>
      <Documents documents={profile.documents} startAdding={startWith === 'documents'} />
    </div>
  );
}
