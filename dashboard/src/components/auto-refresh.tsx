'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useTellGateway } from '@/hooks/use-push';
import { onOurServer, useDataSource } from '@/components/data-source';
import { GATEWAY_URL } from '@/lib/gateway-browser';
import { clearPairing, readPairing, usePairedDevice } from '@/lib/gateway-pairing';
import { gatewayKeys } from '@/lib/query-keys';
import { BROWSER_REFRESH_MS, shouldCatchUp, shouldRefreshServer } from '@/lib/refresh-rules';

/** Many events can come at once (a chat catching up): one refetch for the lot. */
const EVENT_SETTLE_MS = 2_000;
/** After the stream ends or fails, wait this long before opening it again. */
const RECONNECT_MS = 5_000;

/**
 * Keeps the page fresh, keeping the URL (selected job, filters), scroll position and anything typed in a form:
 * - every minute while the tab is visible, and as soon as you come back to it, every gateway query is
 *   refetched (in the browser, from your own gateway: it costs our server nothing);
 * - the server-rendered parts of the page are read again only when you come back to a tab after ten minutes or more
 *   (lib/refresh-rules.ts). They hold no gateway data (the browser reads that), but they run on Vercel and look the
 *   account up in the free database, so a refresh every minute per open tab used up function time and kept the
 *   database awake for nothing. A sign-in that expired while a tab sat open is noticed at that return, or at the next click.
 * - while the tab is visible and this browser is paired, the gateway's event stream (/api/events) is held
 *   open, and a new job, message, draft decision or due sweep refetches at once.
 * With website jobs from our server neither happens: its data changes a few times a day, and an open tab would keep
 * its free database awake. React Query reads it again when you come back after a few minutes.
 * A hidden tab makes no requests and holds no stream: the gateway has a few stream slots only.
 */
export function AutoRefresh() {
  const router = useRouter();
  const client = useQueryClient();
  const device = usePairedDevice();
  const source = useDataSource();
  const hosted = onOurServer(source);
  useTellGateway(Boolean(device) && source === 'gateway');

  useEffect(() => {
    if (hosted) return;
    let last = Date.now();
    let lastServer = Date.now();
    const refresh = () => {
      last = Date.now();
      void client.invalidateQueries({ queryKey: gatewayKeys.all });
    };
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, BROWSER_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // Coming back after a while: catch up at once instead of waiting for the next tick.
      if (shouldCatchUp(Date.now() - last)) refresh();
      if (shouldRefreshServer(Date.now() - lastServer)) {
        lastServer = Date.now();
        router.refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [router, client, hosted]);

  useEffect(() => {
    if (!device || source !== 'gateway') return;
    let stream: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const changed = () => {
      clearTimeout(settle);
      settle = setTimeout(() => void client.invalidateQueries({ queryKey: gatewayKeys.all }), EVENT_SETTLE_MS);
    };

    const open = async () => {
      const secret = readPairing()?.secret;
      if (stopped || stream || !secret || document.visibilityState !== 'visible') return;
      const controller = new AbortController();
      stream = controller;
      try {
        // EventSource cannot send a header, so the stream is read with fetch; the secret never goes in the address.
        const res = await fetch(`${GATEWAY_URL}/api/events`, {
          headers: { Authorization: `Bearer ${secret}` },
          cache: 'no-store',
          credentials: 'omit',
          signal: controller.signal,
        });
        if (res.status === 401) {
          clearPairing();
          return;
        }
        if (!res.ok || !res.body) throw new Error(String(res.status));
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffered = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffered += decoder.decode(value, { stream: true });
          // Events end with a blank line; only the event's name matters here (its data holds ids only).
          const blocks = buffered.split('\n\n');
          buffered = blocks.pop() ?? '';
          if (blocks.some((block) => block.split('\n').some((line) => line.startsWith('event:') && !line.includes('dictation.requested')))) changed();
        }
      } catch {
        // Closed on purpose, the gateway stopped, or the network dropped: the retry below decides.
      } finally {
        if (stream === controller) stream = null;
      }
      if (stopped || controller.signal.aborted) return;
      // Most likely the gateway stopped: ask now, so the pages need not wait for the next minute to say so.
      void client.invalidateQueries({ queryKey: gatewayKeys.answering() });
      retry = setTimeout(() => void open(), RECONNECT_MS);
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void open();
      } else {
        clearTimeout(retry);
        stream?.abort();
        stream = null;
      }
    };

    void open();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(settle);
      stream?.abort();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [device, client, source]);

  return null;
}
