'use client';

import Image from 'next/image';
import { ConnectGatewaySteps } from '@/components/connect-gateway';
import { GatewayQueryProvider } from '@/components/gateway-provider';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { PairingScope } from '@/components/pairing-scope';
import { Button } from '@/components/ui/button';
import { GUEST_SCOPE, usePairedDevice } from '@/lib/gateway-pairing';

/** Google sign-in's route answers with a redirect to Google, so these are full page loads, not client navigations. */
const GOOGLE_START = '/api/auth/google/start';

/** Google sign-in, coming back to `next` (the page that was asked for) when there is one. */
const googleStart = (next: string | null) => (next ? `${GOOGLE_START}?${new URLSearchParams({ next }).toString()}` : GOOGLE_START);

/**
 * The hosted dashboard's front door (accounts). A new visitor first sees how to install the app and connect this
 * browser to it; signing in is offered from the start and becomes the next step once the browser is paired
 * (Tolu, 15 Dec 2026). The pairing waits in the guest slot until someone signs in (lib/gateway-pairing.ts). No
 * gateway data is read here: that starts after sign-in, behind the server's session check.
 */
export function StartView({ error, next }: { error: string | null; next: string | null }) {
  const google = googleStart(next);
  return (
    <PairingScope scope={GUEST_SCOPE}>
      <GatewayQueryProvider>
        <div className="min-h-dvh bg-paper">
          <header className="flex items-center gap-3 bg-ink py-2 pr-2 pl-3 text-white">
            {/* The product name is right beside it, so the logo is decoration to screen readers. */}
            <Image src="/logo.png" alt="" width={28} height={28} priority className="size-7 rounded-md" />
            <span className="text-sm font-bold">Job gateway</span>
            <a href={google} className="ml-auto flex min-h-10 items-center px-2 text-xs underline-offset-2 hover:underline">
              Sign in
            </a>
          </header>
          <main id="main" className="p-2 pb-16">
            <StartSteps error={error} google={google} />
          </main>
        </div>
      </GatewayQueryProvider>
    </PairingScope>
  );
}

function StartSteps({ error, google }: { error: string | null; google: string }) {
  const device = usePairedDevice();
  const errorAlert = error ? (
    <p role="alert" className="text-sm text-red">
      {error}
    </p>
  ) : null;

  return (
    <div className="page-shell is-narrow flex flex-col">
      <PageHeader title={device ? 'Sign in to see your jobs' : 'Get started'}>
        <p>
          {device
            ? 'This browser is connected to your gateway. Sign in so the dashboard knows it is you. Your chats and jobs stay on your computer.'
            : 'Job Gateway reads the WhatsApp and Telegram chats, job websites and alert emails you choose, on your own computer, and gives your AI agent one list of jobs. Install the app, connect this browser to it, then sign in. Only want job websites? Just sign in.'}
        </p>
      </PageHeader>

      {device ? (
        <Module title="Sign in">
          <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
            {errorAlert}
            <div>
              <Button asChild variant="primary">
                <a href={google}>Continue with Google</a>
              </Button>
            </div>
            <p className="text-xs text-muted">Google only tells this dashboard your email address.</p>
          </div>
        </Module>
      ) : (
        <>
          {errorAlert}
          {/* Until the pairing is known (server render, hydration) the steps wait: they read this browser and its permissions. */}
          {device === null ? <ConnectGatewaySteps alwaysOfferApp /> : null}
          <Module title="Already set up, or only want job websites?">
            <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
              <p className="max-w-[70ch]">
                Sign in now. Without the app your AI agent can still search job websites for you, from any browser or phone; chats and alert emails need the app, and you can connect it after.
              </p>
              <div>
                <Button asChild>
                  <a href={google}>Sign in with Google</a>
                </Button>
              </div>
            </div>
          </Module>
        </>
      )}
    </div>
  );
}
