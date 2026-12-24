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
export function StartView({
  error,
  next,
  deleted = false,
  signedOutEverywhere = false,
}: {
  error: string | null;
  next: string | null;
  deleted?: boolean;
  signedOutEverywhere?: boolean;
}) {
  const google = googleStart(next);
  return (
    <PairingScope scope={GUEST_SCOPE}>
      <GatewayQueryProvider>
        <div className="min-h-dvh bg-page">
          <PublicHeader signIn={google} />
          <main id="main" className="mx-auto flex w-full max-w-[76rem] flex-col gap-8 px-4 pt-10 pb-20 sm:px-6 sm:gap-10 sm:pt-16">
            {deleted ? (
              <p role="status" className="border border-line bg-white px-5 py-4 text-[0.9375rem]">
                <strong className="block">Your account is deleted.</strong>
                Everything the website kept for you is gone. You can sign up again at any time.
              </p>
            ) : null}
            {signedOutEverywhere && !deleted ? (
              <p role="status" className="border border-line bg-white px-5 py-4 text-[0.9375rem]">
                <strong className="block">You&rsquo;re signed out of all devices.</strong>
                Sign in again to carry on.
              </p>
            ) : null}
            <div className="flex max-w-[52rem] flex-col gap-4">
              <h1 className="text-[2.25rem] leading-[1.08] font-bold tracking-[-0.03em] text-balance sm:text-[3.25rem]">Every job post you care about, in one list.</h1>
              <p className="max-w-[62ch] text-[1.0625rem] leading-relaxed text-muted text-pretty">
                Job Gateway collects them from your WhatsApp groups, Telegram channels, job websites and alert emails. Your AI agent picks the ones that fit and writes the
                applications. Nothing is sent until you approve it.
              </p>
            </div>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <GetStartedChecklist signUp={google} error={error} />
              <SampleJobs />
            </div>
          </main>
        </div>
      </GatewayQueryProvider>
    </PairingScope>
  );
}
