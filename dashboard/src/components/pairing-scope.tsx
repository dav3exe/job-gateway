'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useEffect, useTransition, type ReactNode } from 'react';
import { useDataSource } from '@/components/data-source';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { forgetThisBrowser } from '@/hooks/use-push';
import { browserGateway } from '@/lib/gateway-browser';
import { announcePairingChange, clearAllPairings, readPairing, setPairingScope, usePairedDevice } from '@/lib/gateway-pairing';
import { accountKeys, gatewayKeys } from '@/lib/query-keys';
import { recordedGatewaySchema } from '@/schemas/account.schema';

/**
 * Makes this tab use the signed-in person's own pairing (lib/gateway-pairing.ts). The scope is set while
 * rendering, before any child reads the pairing; setting it again with the same value does nothing.
 */
export function PairingScope({ scope, children }: { scope: string; children: ReactNode }) {
  setPairingScope(scope);
  useEffect(() => {
    announcePairingChange();
  }, [scope]);
  return children;
}

/**
 * Saves the gateway in the account and, when the gateway still needs one, brings back the signed note that lets
 * its agent work and hands it over (M1-A). This is its own step, not part of pairing: a browser can pair on the
 * sign-in page before anyone is signed in. A gateway older than this has no such route and is only saved.
 */
async function recordGateway(gatewayId: string, name: string, signal: AbortSignal): Promise<void> {
  const link = await browserGateway.accountLink().then(
    (state) => state.required && !state.linked,
    () => false,
  );
  const response = await fetch('/api/gateways', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gatewayId, name, link }),
    signal,
  });
  if (!link || !response.ok) return;
  const { accountLink } = recordedGatewaySchema.parse(await response.json()).data;
  if (accountLink) await browserGateway.setAccountLink(accountLink);
}

/**
 * Accounts only: tells the account which gateway this browser reached (saved, or marked seen now), once per
 * page load and only once it answers, so a gateway that is off keeps the time it was really last seen. Pairings
 * made before gateways had ids take the id from the health check.
 */
export function RecordGateway() {
  const device = usePairedDevice();
  const source = useDataSource();
  const health = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => browserGateway.health(), enabled: Boolean(device) && source === 'gateway' });
  const client = useQueryClient();
  // Home and Jobs share this query and turn a failure into null, so only real data means it answered.
  const answered = Boolean(health.data);
  const healthGatewayId = health.data?.gatewayId ?? null;
  useEffect(() => {
    const pairing = device && answered ? readPairing() : null;
    const gatewayId = pairing?.gatewayId ?? healthGatewayId;
    if (!pairing || !gatewayId) return;
    const controller = new AbortController();
    // Best effort: the dashboard works without it, and the next page load tries again.
    recordGateway(gatewayId, pairing.name, controller.signal).then(
      () => client.invalidateQueries({ queryKey: accountKeys.gateways() }),
      () => undefined,
    );
    return () => {
      controller.abort();
    };
  }, [answered, client, device, healthGatewayId]);
  return null;
}

/**
 * The top bar's Sign out. With accounts, signing out also removes this browser's gateway secrets, so the
 * next person on a shared computer cannot reach the gateway without pairing it again.
 */
export function SignOutForm({ action, forgetPairings }: { action: () => Promise<void>; forgetPairings: boolean }) {
  const [leaving, startLeaving] = useTransition();
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!forgetPairings) return;
        // Accounts: this browser's notifications go first, while the session can still remove them; then the
        // pairings; then the session.
        event.preventDefault();
        startLeaving(async () => {
          await forgetThisBrowser();
          clearAllPairings();
          await action();
        });
      }}
      aria-busy={leaving}
    >
      {/* Below 1024 px an icon (its words for screen readers and in the hint), so the bar stays one line. */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="submit" className="flex min-h-10 min-w-10 items-center justify-center px-2 text-xs text-white underline-offset-2 hover:underline">
            <LogOut aria-hidden className="size-4 lg:hidden" strokeWidth={1.75} />
            <span className="max-lg:sr-only">Sign out</span>
          </button>
        </TooltipTrigger>
        <TooltipContent className="lg:hidden">Sign out</TooltipContent>
      </Tooltip>
    </form>
  );
}
