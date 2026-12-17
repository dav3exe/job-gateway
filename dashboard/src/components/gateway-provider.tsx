'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import Loading from '@/app/(app)/loading';
import { ConnectGateway } from '@/components/connect-gateway';
import { makeQueryClient, useDataSource, useSavedGateways } from '@/components/data-source';
import { LoadFailed } from '@/components/load-failed';

/**
 * The query cache for gateway data read in the browser (H4). It lives in the signed-in layout, so signing
 * out (which leaves it) drops the cache.
 */
export function GatewayQueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** What an account without a gateway cannot use yet, and why, by page. */
const NEEDS_GATEWAY: Record<string, { title: string; intro: string }> = {
  '/messages': { title: 'Messages', intro: 'Your WhatsApp and Telegram messages are read by the Job Gateway app on your computer, and they stay there. Install it to see them here.' },
  '/search': { title: 'Search', intro: 'Search looks through the chats, flyers and voice notes kept by the Job Gateway app on your computer. Install it to search them here.' },
  '/gateway': { title: 'Gateway', intro: 'You are using job websites only. Install the Job Gateway app to also get jobs from WhatsApp, Telegram and job alert emails, and to search websites more often.' },
};

/**
 * Shows the page once it is known where to read from: from the gateway when this browser is paired, or from our
 * server for an account without one (M1-3), except the pages about a gateway's own data. Otherwise the Connect
 * screen.
 */
export function GatewayGate({ children }: { children: ReactNode }) {
  const source = useDataSource();
  const pathname = usePathname();
  const saved = useSavedGateways(source === 'failed');
  if (source === 'unknown') return <Loading />;
  if (source === 'failed') return <LoadFailed error={saved.error} onRetry={() => saved.refetch()} />;
  if (source === 'connect') return <ConnectGateway />;
  const needs = source === 'hosted' ? NEEDS_GATEWAY[pathname] : undefined;
  return needs ? <ConnectGateway {...needs} /> : children;
}
