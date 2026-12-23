'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { RouteSkeleton } from '@/components/page-skeletons';
import { ConnectGateway } from '@/components/connect-gateway';
import { CopyNotice } from '@/components/copy-notice';
import { makeQueryClient, useDataSource, usePaired, useSavedGateways } from '@/components/data-source';
import { GatewayOff } from '@/components/gateway-off';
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
  '/profile': { title: 'Your profile', intro: 'Your profile is kept by the Job Gateway app on your computer, so your agents there can fill in job applications for you. Install it to add your details.' },
  '/messages': { title: 'Messages', intro: 'Your WhatsApp and Telegram messages are read by the Job Gateway app on your computer, and they stay there. Install it to see them here.' },
  '/search': { title: 'Search', intro: 'Search looks through the chats, flyers and voice notes kept by the Job Gateway app on your computer. Install it to search them here.' },
  '/gateway': { title: 'Gateway', intro: 'You are using job websites only. Install the Job Gateway app to also get jobs from WhatsApp, Telegram and job alert emails, and to search websites more often.' },
};

/** What each page is called while its gateway is off. */
const TITLES: Record<string, string> = { '/': 'Home', '/profile': 'Your profile', '/jobs': 'Jobs', '/agent': 'Your agent', '/search': 'Search', '/messages': 'Messages', '/sources': 'Sources', '/gateway': 'Gateway' };
/** Pages about the gateway's own data, which a copy never holds. */
const NOT_IN_COPY = new Set(['/profile', '/messages', '/search', '/gateway']);

/**
 * Shows the page once it is known where to read from: from the gateway when this browser is paired, or from our
 * server for an account without one (M1-3) or with a copy there (M1-4), except the pages about a gateway's own data.
 * Otherwise that the gateway is off, or the Connect screen ("What each page shows" in docs/plans/mobile.md).
 */
export function GatewayGate({ children }: { children: ReactNode }) {
  const source = useDataSource();
  const pathname = usePathname();
  const paired = usePaired();
  // Only reads what settling the source already asked for: asking here too would start over on each failure, for ever.
  const saved = useSavedGateways(false);
  if (source === 'unknown') return <RouteSkeleton />;
  if (source === 'failed') return <LoadFailed error={saved.error} onRetry={() => saved.refetch()} />;
  if (source === 'connect') return <ConnectGateway />;
  const title = TITLES[pathname] ?? 'Job gateway';
  if (source === 'off') return <GatewayOff title={title} />;
  if (source === 'copy') {
    // A browser that is not paired can still be connected here, if it is on the gateway's computer.
    if (NOT_IN_COPY.has(pathname)) return pathname === '/gateway' && !paired ? <ConnectGateway title={title} /> : <GatewayOff title={title} />;
    return (
      <>
        <CopyNotice />
        {children}
      </>
    );
  }
  const needs = source === 'hosted' ? NEEDS_GATEWAY[pathname] : undefined;
  return needs ? <ConnectGateway {...needs} /> : children;
}
