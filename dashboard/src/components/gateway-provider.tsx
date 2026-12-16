'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ConnectGateway } from '@/components/connect-gateway';
import { HostedAgent } from '@/components/hosted-agent';
import { GatewayError } from '@/lib/gateway-core';
import { usePairedDevice } from '@/lib/gateway-pairing';

/** Gateway data changes all the time, but not every second: a minute matches AutoRefresh. */
const STALE_MS = 30_000;

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_MS,
        // Retrying a refusal (400 to 499) gives the same answer; a gateway that is down is worth one more try.
        retry: (failures, error) => !(error instanceof GatewayError && error.status >= 400 && error.status < 500) && failures < 1,
      },
    },
  });
}

/**
 * The query cache for gateway data read in the browser (H4). It lives in the signed-in layout, so signing
 * out (which leaves it) drops the cache.
 */
export function GatewayQueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/**
 * Shows the Connect screen instead of the page until this browser is paired with the gateway. While the
 * pairing is not known yet (server render, hydration), the page shows as rendered. With accounts, the Agent page
 * works without a gateway: its agent uses our server (M1-2).
 */
export function GatewayGate({ accounts, children }: { accounts: boolean; children: ReactNode }) {
  const device = usePairedDevice();
  const pathname = usePathname();
  if (device !== null) return children;
  return accounts && pathname === '/agent' ? <HostedAgent /> : <ConnectGateway />;
}
