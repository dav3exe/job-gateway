'use client';

import { GatewayQueryProvider } from '@/components/gateway-provider';
import { GetStartedChecklist } from '@/components/get-started-checklist';
import { PairingScope } from '@/components/pairing-scope';
import { PublicHeader } from '@/components/public-header';
import { GUEST_SCOPE } from '@/lib/gateway-pairing';
import { SampleJobs } from './sample-jobs';

/** Google sign-in's route answers with a redirect to Google, so these are full page loads, not client navigations. */
const GOOGLE_START = '/api/auth/google/start';

/** Google sign-in, coming back to `next` (the page that was asked for) when there is one. */
const googleStart = (next: string | null) => (next ? `${GOOGLE_START}?${new URLSearchParams({ next }).toString()}` : GOOGLE_START);

/**
 * The hosted dashboard's front door (accounts): what Job Gateway does in one line, then getting started as one
 * checklist (sign up, install the app, connect this browser) beside a sample of the jobs list. A browser can connect
 * before signing in: the pairing waits in the guest slot until someone signs in (lib/gateway-pairing.ts). No gateway
 * data is read here: that starts after sign-in, behind the server's session check.
 */
export function StartView({ error, next }: { error: string | null; next: string | null }) {
  const google = googleStart(next);
  return (
    <PairingScope scope={GUEST_SCOPE}>
      <GatewayQueryProvider>
        <div className="min-h-dvh bg-paper">
          <PublicHeader signIn={google} />
          <main id="main" className="mx-auto flex w-full max-w-[76rem] flex-col gap-6 px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
            <div className="flex max-w-[48rem] flex-col gap-2">
              <h1 className="text-[1.75rem] leading-tight font-bold text-balance sm:text-[2.25rem]">Every job post you care about, in one list your AI agent works through.</h1>
              <p className="max-w-[70ch] text-base text-muted text-pretty">
                Job Gateway collects job posts from the WhatsApp groups, Telegram channels, job websites and job alert emails you choose, for any kind of work. Your agent never
                sends anything without your approval.
              </p>
            </div>
            <div className="grid items-start gap-2 lg:grid-cols-2">
              <GetStartedChecklist signUp={google} error={error} />
              <SampleJobs />
            </div>
          </main>
        </div>
      </GatewayQueryProvider>
    </PairingScope>
  );
}
