'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocalNetworkAccess } from '@/hooks/use-local-network-access';
import { browserName, isSupportedBrowser } from '@/lib/browser';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { savePairing, usePairedDevice } from '@/lib/gateway-pairing';
import { gatewayKeys } from '@/lib/query-keys';
import { pairingCodeSchema, type PairingCodeInput, type PairingCodeValues } from '@/schemas/pairing.schema';

const messageOf = (error: unknown, fallback: string): string => (error instanceof GatewayError ? error.message : fallback);

interface Pairing {
  pairingId: string;
  expiresAt: string;
  name: string;
}

/**
 * Where connecting this browser to the app stands:
 * - pending: this browser's pairing is not read yet (server render, hydration).
 * - paired: done.
 * - unsupported: not Chrome or Edge, so the app is never looked for.
 * - denied: the browser blocks this site from reaching the app.
 * - ask: the browser will ask before this site may reach the app, so the page waits for "Look for the app".
 * - looking, missing: looking for the app, or it does not answer.
 * - found: the app answers and can give a pairing code; pairing: a code is waiting to be typed.
 */
export type ConnectStatus = 'pending' | 'paired' | 'unsupported' | 'denied' | 'ask' | 'looking' | 'missing' | 'found' | 'pairing';

/**
 * Looks for the app on this computer and pairs this browser with it. It first checks the app answers this site at
 * all, then asks it for a code (shown only in the app's own window or terminal), and trades the code the owner
 * types for this browser's secret.
 */
export function useGatewayConnection() {
  const device = usePairedDevice();
  const supported = typeof navigator !== 'undefined' && isSupportedBrowser(navigator.userAgent);
  const access = useLocalNetworkAccess();
  // While the browser would ask, the page waits for "Look for the app", so the prompt comes after the explanation.
  const [lookNow, setLookNow] = useState(false);
  const mayLook = access === 'not-needed' || access === 'unknown' || access === 'granted' || (access === 'prompt' && lookNow);
  const reach = useQuery({
    queryKey: [...gatewayKeys.all, 'reachable'],
    queryFn: () => browserGateway.reachable(),
    staleTime: 0,
    retry: false,
    enabled: device === null && supported && mayLook,
  });
  const [pairing, setPairing] = useState<Pairing | null>(null);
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

  let status: ConnectStatus;
  if (device === undefined) status = 'pending';
  else if (device) status = 'paired';
  else if (!supported) status = 'unsupported';
  else if (access === 'denied') status = 'denied';
  else if (access === 'prompt' && !lookNow) status = 'ask';
  else if (access === 'checking' || reach.isPending) status = 'looking';
  else if (reach.data === false) status = 'missing';
  else if (pairing) status = 'pairing';
  else status = 'found';

  return {
    status,
    look: () => setLookNow(true),
    retry: () => void reach.refetch(),
    retrying: reach.isFetching,
    pairing,
    ended,
    endPairing: (message: string) => {
      setPairing(null);
      setEnded(message);
    },
    start,
  };
}

export type GatewayConnection = ReturnType<typeof useGatewayConnection>;

/** What the Connect step shows for each status. `current` makes its one action the view's red button. */
export function ConnectStepBody({ connection, current }: { connection: GatewayConnection; current: boolean }) {
  const { status } = connection;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  switch (status) {
    case 'pending':
    case 'paired':
      return null;
    case 'unsupported':
      return (
        <>
          <p>Connecting works in Chrome and Edge for now. On the computer that runs the app, open this address in one of them:</p>
          <code className="break-all">{origin}</code>
        </>
      );
    case 'denied':
      return (
        <>
          <p>Your browser is blocking this site from reaching the app on this computer. To allow it:</p>
          <ol className="flex list-decimal flex-col gap-1 pl-5">
            <li>Click the icon at the left of the address bar.</li>
            <li>Find the setting for apps and services on this device (Chrome calls it local network access) and set it to Allow.</li>
            <li>This page carries on by itself once it is allowed. If it does not, reload it.</li>
          </ol>
        </>
      );
    case 'ask':
      return (
        <>
          <p>
            Already installed the app? Look for it on this computer. Your browser then asks whether this site may reach apps on this device: choose{' '}
            <span className="font-bold">Allow</span>.
          </p>
          <div>
            <Button type="button" variant={current ? 'primary' : 'default'} onClick={connection.look}>
              Look for the app
            </Button>
          </div>
        </>
      );
    case 'looking':
      return (
        <p role="status" className="text-muted">
          Looking for the app on this computer…
        </p>
      );
    case 'missing':
      return (
        <>
          <p className="text-muted">The app is not running on this computer yet. Once you have opened it, look again.</p>
          <div>
            <Button type="button" variant={current ? 'primary' : 'default'} disabled={connection.retrying} aria-busy={connection.retrying} onClick={connection.retry}>
              {connection.retrying ? 'Looking…' : 'Look again'}
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer font-medium underline underline-offset-2">Opened the app and still not found? What to check</summary>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-muted">
              <li>Make sure the Job Gateway app is open. If you run it from the project folder instead, run <code className="num">npm.cmd start</code> there.</li>
              <li>If your browser asked whether this site may reach apps on this device and you chose Block, allow it again: click the icon at the left of the address bar.</li>
              <li>
                If you run the gateway yourself, its <code>.env</code> must list this site in <code>DASHBOARD_ORIGINS</code>: <code className="break-all">{origin}</code>. Restart the gateway
                after changing it.
              </li>
            </ul>
          </details>
        </>
      );
    case 'pairing':
      return connection.pairing ? <CodeForm pairing={connection.pairing} onEnded={connection.endPairing} /> : null;
    case 'found':
      return (
        <>
          <p>The app is running on this computer. Ask it for a code: it shows the code only in its own window, so only someone at this computer can connect.</p>
          {connection.ended ? (
            <p role="alert" className="text-red">
              {connection.ended}
            </p>
          ) : null}
          {connection.start.isError ? (
            <p role="alert" className="text-red">
              {messageOf(connection.start.error, 'The app could not start connecting. Try again.')}
            </p>
          ) : null}
          <div>
            <Button
              type="button"
              variant={current ? 'primary' : 'default'}
              disabled={connection.start.isPending}
              aria-busy={connection.start.isPending}
              onClick={() => connection.start.mutate()}
            >
              {connection.start.isPending ? 'Asking…' : 'Get a pairing code'}
            </Button>
          </div>
        </>
      );
  }
}

function CodeForm({ pairing, onEnded }: { pairing: Pairing; onEnded: (message: string) => void }) {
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
      setError('code', { message: messageOf(error, 'Could not connect. Try again.') });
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
        The app is showing a 6 digit code for <span className="font-bold">{pairing.name}</span>. Type it here before {until}.
      </p>
      <FormField id="pairing-code" label="Pairing code" error={errors.code?.message}>
        {(control) => (
          // autoFocus: the one field on this screen, opened by the button just pressed
          <Input {...control} {...register('code')} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="num w-40 tracking-widest" />
        )}
      </FormField>
      {/* No Cancel: the app runs one pairing at a time, so a new code could not be asked for until this one ends anyway. */}
      <div>
        <Button type="submit" variant="primary" disabled={confirm.isPending} aria-busy={confirm.isPending}>
          {confirm.isPending ? 'Connecting…' : 'Connect this browser'}
        </Button>
      </div>
    </form>
  );
}
