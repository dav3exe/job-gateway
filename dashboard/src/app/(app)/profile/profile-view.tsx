'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { LoadFailed } from '@/components/load-failed';
import { RouteSkeleton } from '@/components/page-skeletons';
import { browserGateway } from '@/lib/gateway-browser';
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
  if (query.isError) return <LoadFailed error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <RouteSkeleton />;
  const profile = query.data;
  const first = isUnfilled(profile) && startWith === null;
  return (
    <div className={cn('page-shell flex flex-col gap-0 sm:gap-0', first && 'is-narrow')}>
      <header className="pb-1">
        <Link href="/" className="inline-flex min-h-8 items-center gap-1 text-[0.8125rem] font-medium underline underline-offset-2">
          <ChevronLeft aria-hidden className="size-4" strokeWidth={1.5} />
          Back to Home
        </Link>
        <h1 className="text-[1.625rem] leading-tight font-bold sm:text-[2rem]">Your profile</h1>
        <p className="mt-1.5 max-w-2xl text-base text-muted">Your AI agents use these details to fill in job applications for you. Change them here, or tell your agent what to change.</p>
        <p className="mt-1.5 mb-3 max-w-[88ch] text-[0.8125rem] text-muted">
          Your profile is kept on this computer. The AI agents you connect can read and change it, and what they read goes to their AI provider.
        </p>
      </header>
      {first ? <FirstVisit profile={profile} onStart={setStartWith} /> : <Filled profile={profile} startWith={startWith} />}
      <p className="mt-3.5 max-w-[88ch] text-[0.8125rem] text-muted">
        Don&apos;t add passwords, bank or card numbers, or ID numbers. If an application asks for one, your agent will ask you. The kinds of jobs you want, and where, go in{' '}
        <Link href="/gateway#instructions" className="text-ink underline underline-offset-2">your instructions</Link>.
      </p>
    </div>
  );
}

function Filled({ profile, startWith }: { profile: Profile; startWith: StartWith | null }) {
  return (
    <div className="flex flex-col gap-2">
      {profile.missing.length > 0 ? (
        <section aria-label="What your profile needs" className="module px-4 py-3">
          <p className="text-[0.9375rem] font-bold">Your profile still needs {needsText(profile.missing)}.</p>
          <p className="text-[0.8125rem] text-muted">Everything else is optional.</p>
        </section>
      ) : (
        <CheckProfile needsCheck={profile.needsCheck} />
      )}
      {profile.needsCheck ? null : <AgentChanges />}
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        <ContactDetails profile={profile.profile} startEditing={startWith === 'contact'} className="lg:col-span-5" />
        <Experience profile={profile.profile} startOpen={startWith === 'experience'} className="lg:col-span-7" />
      </div>
      <Documents documents={profile.documents} startAdding={startWith === 'documents'} />
    </div>
  );
}
