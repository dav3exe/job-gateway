'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAccounts, useDataSource } from '@/components/data-source';
import { FormField } from '@/components/form-field';
import { DownloadAppBody } from '@/components/download-app';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { SavedGateways } from '@/components/saved-gateways';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocalNetworkAccess } from '@/hooks/use-local-network-access';
import { browserName, isSupportedBrowser } from '@/lib/browser';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { savePairing } from '@/lib/gateway-pairing';
import { gatewayKeys } from '@/lib/query-keys';
import { pairingCodeSchema, type PairingCodeInput, type PairingCodeValues } from '@/schemas/pairing.schema';

const messageOf = (error: unknown, fallback: string): string => (error instanceof GatewayError ? error.message : fallback);

/**
 * Shown instead of a page that needs the gateway until this browser is paired with it. `title` and `intro` say why,
 * for an account without one; otherwise the account's own gateways show, with when each was last seen.
 */
export function ConnectGateway({ title = 'Connect this browser', intro }: { title?: string; intro?: string }) {
  const accounts = useAccounts();
  // A phone, or a browser not paired yet, that reads the copy already: pairing is only for the rest.
  const copy = useDataSource() === 'copy';
  return (
    <div className="page-shell flex flex-col">
      <PageHeader title={title}>
        <p>
          {intro ??
            (copy
              ? 'You are reading the website jobs your gateway copied to your account. To see your chats and alert emails too, open this page on the computer that runs it and pair the browser there.'
              : 'The dashboard reads your jobs and chats straight from the Job Gateway app on this computer.')}
          {!intro && !copy && isSupportedBrowser(navigator.userAgent) ? ' Install the app if you have not yet, then pair this browser once so the app knows it is you.' : null}
        </p>
      </PageHeader>
      {accounts && !intro ? <SavedGateways /> : null}
      <ConnectGatewaySteps />
    </div>
  );
}

/**
 * Install the app, then pair. It first checks the gateway answers this site at all, then asks it for a code
 * (shown only in the gateway's own window or terminal), and trades the code the owner types for this browser's
 * secret. A browser that is not supported is told so, and the gateway is never looked for. `alwaysOfferApp`
 * keeps the download showing even once the gateway answers (the sign-in page, where it comes first).
 */
export function ConnectGatewaySteps({ alwaysOfferApp = false }: { alwaysOfferApp?: boolean }) {
  const supported = isSupportedBrowser(navigator.userAgent);
  const access = useLocalNetworkAccess();
  // While the browser would ask, the page waits for "Look for my gateway", so the prompt comes after the explanation.
  const [lookNow, setLookNow] = useState(false);
  const mayLook = access === 'not-needed' || access === 'unknown' || access === 'granted' || (access === 'prompt' && lookNow);
  const reach = useQuery({ queryKey: [...gatewayKeys.all, 'reachable'], queryFn: () => browserGateway.reachable(), staleTime: 0, retry: false, enabled: supported && mayLook });
  const [pairing, setPairing] = useState<{ pairingId: string; expiresAt: string; name: string } | null>(null);
  const [ended, setEnded] = useState<string | null>(null);

  const start = useMutation({
    mutationFn: async () => {
      const name = browserName(navigator.userAgent);
      const started = await browserGateway.pairStart(name);
      return { ...started, name };
    },
    onSuccess: (started) => {
      setEnded(null);
      setPairing(started);
    },
  });

  const notAnswering = reach.data === false;
  // The app may not be installed yet: offer it until the gateway answers (hidden while looking, so a running
  // gateway does not flash it), and in a browser that is not supported, which never looks. Its download is the
  // red button only where this view has no other.
  const offerApp = !supported || access === 'denied' || (access === 'prompt' && !lookNow) || notAnswering;

  return (
    <>
      {offerApp || alwaysOfferApp ? (
        <Module title="Install the Job Gateway app" className="max-w-4xl">
          <DownloadAppBody
            primary={!supported || notAnswering || access === 'denied'}
            intro={
              <p>
                It runs on your computer, reads the chats, websites and job alert emails you choose, and keeps everything on that computer.{' '}
                {supported ? 'Install it and open it, then pair this browser below.' : 'Install it and open it, then open this page in Chrome or Edge to pair.'}
              </p>
            }
          />
        </Module>
      ) : null}

      <Module title="Your gateway" className="max-w-4xl">
        <div className="flex flex-col gap-3 p-3 text-[0.8125rem]">
          {!supported ? (
            <div role="alert" className="flex flex-col gap-2">
              <p className="font-bold">This browser is not supported yet.</p>
              <p className="text-muted">The dashboard works in Chrome and Edge for now. On the computer where your gateway runs, open this address in Chrome or Edge:</p>
              <code className="break-all">{window.location.origin}</code>
            </div>
          ) : access === 'denied' ? (
            <div role="alert" className="flex flex-col gap-2">
              <p className="font-bold">Your browser is blocking this site from reaching the gateway.</p>
              <p className="text-muted">The gateway runs on this computer, and this site needs your permission to reach it. To allow it again:</p>
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-muted">
                <li>Click the icon at the left of the address bar.</li>
                <li>Find the setting for apps and services on this device (Chrome calls it local network access) and set it to Allow.</li>
                <li>This page carries on by itself once it is allowed. If it does not, reload it.</li>
              </ol>
            </div>
          ) : access === 'prompt' && !lookNow ? (
            <div className="flex flex-col gap-2">
              <p>
                The gateway runs on this computer. When this page first looks for it, your browser asks whether this site may reach apps and services on this device. Choose <span className="font-bold">Allow</span>. The gateway still answers only browsers you pair with a code from its own window.
              </p>
              <div>
                <Button type="button" variant="primary" size="sm" onClick={() => setLookNow(true)}>
                  Look for my gateway
                </Button>
              </div>
            </div>
          ) : access === 'checking' || reach.isPending ? (
            <p role="status" className="text-muted">
              Looking for your gateway…
            </p>
          ) : notAnswering ? (
            <div role="alert" className="flex flex-col gap-2">
              <p className="font-bold">Your gateway is not answering.</p>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-muted">
                <li>Not installed yet? Download it above, install it and open it.</li>
                <li>Installed: open the Job Gateway app, or run <code className="num">npm.cmd start</code> in the project folder.</li>
                <li>If your browser asked whether this site may reach devices on your network and you chose Block, allow it again in the site settings (the icon at the left of the address bar).</li>
                <li>
                  If you run the gateway yourself, its <code>.env</code> must list this site in <code>DASHBOARD_ORIGINS</code>: <code className="break-all">{window.location.origin}</code>. Restart the gateway after changing it.
                </li>
              </ul>
              <div>
                <Button type="button" size="sm" disabled={reach.isFetching} aria-busy={reach.isFetching} onClick={() => void reach.refetch()}>
                  {reach.isFetching ? 'Looking…' : 'Try again'}
                </Button>
              </div>
            </div>
          ) : pairing ? (
            <CodeForm
              pairing={pairing}
              onEnded={(message) => {
                setPairing(null);
                setEnded(message);
              }}
            />
          ) : (
            <div className="flex flex-col gap-2">
              <p>
                The gateway is running. Ask it for a code: it shows the code in the Job Gateway window (or in the terminal where the gateway runs), and nowhere else, so only someone at this computer can pair.
              </p>
              {ended ? (
                <p role="alert" className="text-red">
                  {ended}
                </p>
              ) : null}
              {start.isError ? (
                <p role="alert" className="text-red">
                  {messageOf(start.error, 'The gateway could not start pairing. Try again.')}
                </p>
              ) : null}
              <div>
                <Button type="button" variant="primary" size="sm" disabled={start.isPending} aria-busy={start.isPending} onClick={() => start.mutate()}>
                  {start.isPending ? 'Asking…' : 'Get a pairing code'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Module>
    </>
  );
}

function CodeForm({ pairing, onEnded }: { pairing: { pairingId: string; expiresAt: string; name: string }; onEnded: (message: string) => void }) {
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<PairingCodeInput, unknown, PairingCodeValues>({ resolver: zodResolver(pairingCodeSchema), defaultValues: { code: '' } });

  const client = useQueryClient();
  const confirm = useMutation({
    mutationFn: (code: string) => browserGateway.pairConfirm(pairing.pairingId, code),
    onSuccess: ({ device, secret, gatewayId }) => {
      // A new pairing starts with an empty cache, so nothing read before (or refused) shows.
      client.clear();
      savePairing({ secret, deviceId: device.id, name: device.name, ...(gatewayId ? { gatewayId } : {}) });
    },
    onError: (error) => {
      // 410: the code expired, was used up or replaced; only a new code helps.
      if (error instanceof GatewayError && error.status === 410) {
        onEnded(error.message);
        return;
      }
      setError('code', { message: messageOf(error, 'Could not pair. Try again.') });
      setFocus('code');
    },
  });

  const until = new Date(pairing.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const onSubmit = handleSubmit(
    (values) => confirm.mutate(values.code),
    () => setFocus('code'),
  );

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-3">
      <p>
        The gateway is showing a 6 digit code for <span className="font-bold">{pairing.name}</span>. Type it here before {until}.
      </p>
      <FormField id="pairing-code" label="Pairing code" error={errors.code?.message}>
        {(control) => (
          // autoFocus: the one field on this screen, opened by the button just pressed
          <Input {...control} {...register('code')} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="num w-40 tracking-widest" />
        )}
      </FormField>
      {/* No Cancel: the gateway runs one pairing at a time, so a new code could not be asked for until this one ends anyway. */}
      <div>
        <Button type="submit" variant="primary" size="sm" disabled={confirm.isPending} aria-busy={confirm.isPending}>
          {confirm.isPending ? 'Pairing…' : 'Pair this browser'}
        </Button>
      </div>
    </form>
  );
}
