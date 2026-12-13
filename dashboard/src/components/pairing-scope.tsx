'use client';

import { useQuery } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { browserGateway } from '@/lib/gateway-browser';
import { announcePairingChange, clearAllPairings, readPairing, setPairingScope, usePairedDevice } from '@/lib/gateway-pairing';
import { gatewayKeys } from '@/lib/query-keys';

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
 * Accounts only: tells the account which gateway this browser reached (saved, or marked seen now), once per
 * page load. Pairings made before gateways had ids take the id from the health check.
 */
export function RecordGateway() {
  const device = usePairedDevice();
  const health = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => browserGateway.health(), enabled: Boolean(device) });
  const healthGatewayId = health.data?.gatewayId ?? null;
  useEffect(() => {
    const pairing = device ? readPairing() : null;
    const gatewayId = pairing?.gatewayId ?? healthGatewayId;
    if (!pairing || !gatewayId) return;
    const controller = new AbortController();
    // Best effort: the dashboard works without it, and the next page load tries again.
    void fetch('/api/gateways', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gatewayId, name: pairing.name }),
      signal: controller.signal,
    }).catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, [device, healthGatewayId]);
  return null;
}

/**
 * The top bar's Sign out. With accounts, signing out also removes this browser's gateway secrets, so the
 * next person on a shared computer cannot reach the gateway without pairing it again.
 */
export function SignOutForm({ action, forgetPairings }: { action: () => Promise<void>; forgetPairings: boolean }) {
  return (
    <form
      action={action}
      onSubmit={() => {
        if (forgetPairings) clearAllPairings();
      }}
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
