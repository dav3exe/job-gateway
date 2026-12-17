'use client';

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError, type GatewayApi } from '@/lib/gateway-core';
import { usePairedDevice } from '@/lib/gateway-pairing';
import { hostedGateway, savedGateways } from '@/lib/hosted-client';
import { accountKeys, gatewayKeys } from '@/lib/query-keys';

/**
 * Where the pages read from (M1-3 in docs/plans/mobile.md):
 * - gateway: this browser is paired, so everything comes from the gateway, running or not;
 * - hosted: the account has no gateway, so website jobs come from our server;
 * - connect: the account has a gateway this browser cannot read. Its website jobs are on it, so showing (or
 *   filling) an empty list here would start a second one; this changes once gateways sync (M1-4);
 * - unknown: not settled yet, so nothing is asked of either; failed: the account's gateways could not be read.
 */
export type DataSource = 'gateway' | 'hosted' | 'connect' | 'unknown' | 'failed';

/** Gateway data changes all the time, but not every second: a minute matches AutoRefresh. */
const STALE_MS = 30_000;
/** Our server's data changes when the agent runs, once or twice a day, and every read wakes the free database. */
const HOSTED_STALE_MS = 5 * 60_000;

export function makeQueryClient(staleTime = STALE_MS): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime,
        // Retrying a refusal (400 to 499) gives the same answer; a gateway that is down is worth one more try.
        retry: (failures, error) => !(error instanceof GatewayError && error.status >= 400 && error.status < 500) && failures < 1,
      },
    },
  });
}

/** The signed-in account's gateways (accounts only), from our server. */
export function useSavedGateways(enabled: boolean) {
  return useQuery({ queryKey: accountKeys.gateways(), queryFn: savedGateways, enabled, staleTime: HOSTED_STALE_MS });
}

const DataSourceContext = createContext<{ source: DataSource; accounts: boolean }>({ source: 'unknown', accounts: false });

export const useDataSource = (): DataSource => use(DataSourceContext).source;
export const useAccounts = (): boolean => use(DataSourceContext).accounts;

/** The API behind the pages that work with or without a gateway. */
export const useJobsApi = (): GatewayApi => (useDataSource() === 'hosted' ? hostedGateway : browserGateway);

function useSettledSource(accounts: boolean): DataSource {
  const device = usePairedDevice();
  const saved = useSavedGateways(accounts && device === null);
  if (device === undefined) return 'unknown';
  if (device) return 'gateway';
  if (!accounts) return 'connect';
  if (saved.data) return saved.data.length > 0 ? 'connect' : 'hosted';
  return saved.isError ? 'failed' : 'unknown';
}

/** Settles the source once for the whole frame. Each source has its own cache, so their data never mixes. */
export function DataSourceProvider({ accounts, children }: { accounts: boolean; children: ReactNode }) {
  const source = useSettledSource(accounts);
  const gatewayClient = useQueryClient();
  const [hostedClient] = useState(() => makeQueryClient(HOSTED_STALE_MS));

  // Once this browser is no longer paired, nothing the gateway sent stays readable. On the way out, so a query the
  // next screen starts (looking for the gateway) is not removed with them.
  useEffect(() => {
    if (source !== 'gateway') return;
    return () => {
      gatewayClient.removeQueries({ queryKey: gatewayKeys.all });
    };
  }, [source, gatewayClient]);

  return (
    <DataSourceContext value={{ source, accounts }}>
      <QueryClientProvider client={source === 'hosted' ? hostedClient : gatewayClient}>{children}</QueryClientProvider>
    </DataSourceContext>
  );
}
