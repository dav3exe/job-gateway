'use client';

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useGatewayAnswers } from '@/hooks/use-gateway-answers';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError, type GatewayApi } from '@/lib/gateway-core';
import { usePairedDevice } from '@/lib/gateway-pairing';
import { copyGateway, hostedGateway, savedGateways } from '@/lib/hosted-client';
import { accountKeys, gatewayKeys } from '@/lib/query-keys';
import { copySyncedAt, onOurServer, settledSource, type DataSource } from '@/lib/settled-source';

/** Settled by the rules in lib/settled-source.ts. */
export { onOurServer, type DataSource } from '@/lib/settled-source';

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

interface DataSourceValue {
  source: DataSource;
  accounts: boolean;
  /** Where account data is cached, whichever source the pages read: the same list decides the source itself. */
  accountClient: QueryClient | undefined;
  /** This browser is paired, so anything but the gateway itself is shown only because that does not answer. */
  paired: boolean;
}

const DataSourceContext = createContext<DataSourceValue>({ source: 'unknown', accounts: false, accountClient: undefined, paired: false });

export const useDataSource = (): DataSource => use(DataSourceContext).source;
export const useAccounts = (): boolean => use(DataSourceContext).accounts;

/** The cache that holds the account's own data (accountKeys.gateways). */
export function useAccountClient(): QueryClient {
  const nearest = useQueryClient();
  return use(DataSourceContext).accountClient ?? nearest;
}

/** The signed-in account's gateways (accounts only), from our server. */
export function useSavedGateways(enabled: boolean) {
  return useQuery({ queryKey: accountKeys.gateways(), queryFn: savedGateways, enabled, staleTime: HOSTED_STALE_MS }, useAccountClient());
}

export const usePaired = (): boolean => use(DataSourceContext).paired;

/** When the copy of a gateway's website jobs on our server was last in step with it; null without one. */
export const useCopySyncedAt = (): string | null => copySyncedAt(useSavedGateways(useAccounts()).data);

/** The gateway has been silent for a day, so an agent may work on our server until it is back. */
export const useGatewayAway = (): boolean => useSavedGateways(useAccounts()).data?.some((gateway) => gateway.copy?.away) ?? false;

/** The API behind the pages that work with or without a gateway. */
const APIS: Partial<Record<DataSource, GatewayApi>> = { hosted: hostedGateway, copy: copyGateway };
export const useJobsApi = (): GatewayApi => APIS[useDataSource()] ?? browserGateway;

function useSettledSource(accounts: boolean, device: string | null | undefined): DataSource {
  const answering = useGatewayAnswers(Boolean(device));
  const saved = useSavedGateways(accounts && (device === null || answering === false));
  return settledSource({ device, accounts, answering, gateways: saved.data, failed: saved.isError });
}

/** Settles the source once for the whole frame. Each source has its own cache, so their data never mixes. */
export function DataSourceProvider({ accounts, children }: { accounts: boolean; children: ReactNode }) {
  const device = usePairedDevice();
  const source = useSettledSource(accounts, device);
  const paired = Boolean(device);
  const gatewayClient = useQueryClient();
  const [hostedClient] = useState(() => makeQueryClient(HOSTED_STALE_MS));

  const value = useMemo(() => ({ source, accounts, accountClient: gatewayClient, paired }), [source, accounts, gatewayClient, paired]);

  // Once this browser is no longer paired, nothing the gateway sent stays readable. On the way out, so a query the
  // next screen starts (looking for the gateway) is not removed with them.
  useEffect(() => {
    if (!device) return;
    return () => {
      gatewayClient.removeQueries({ queryKey: gatewayKeys.all });
    };
  }, [device, gatewayClient]);

  return (
    <DataSourceContext value={value}>
      <QueryClientProvider client={onOurServer(source) ? hostedClient : gatewayClient}>{children}</QueryClientProvider>
    </DataSourceContext>
  );
}
