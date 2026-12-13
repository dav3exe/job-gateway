'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { browserGateway, type FileKind } from '@/lib/gateway-browser';

/** The gateway's links last 60 seconds; a failure sooner than this is the file itself, not the link. */
const EXPIRED_AFTER_MS = 55_000;

/**
 * A short-lived gateway link for a picture, flyer or document, for an <img>, an <iframe> or a download (H4).
 * The key is outside ['gateway'], so the minute refresh does not swap a loaded image's address and load it
 * again. A link that expired before the browser used it (a lazy image far down a conversation, a viewer
 * opened later, a page kept from earlier) is renewed by calling `renew` from the element's error handler: it
 * says false when the link was fresh, meaning the file itself is missing, so the caller shows its fallback.
 * `keepFresh` renews it every 45 seconds instead, for a plain link that can be clicked at any time.
 */
export function useFileLink(kind: FileKind, id: string | null, { keepFresh = false }: { keepFresh?: boolean } = {}) {
  const query = useQuery({
    queryKey: ['file-link', kind, id] as const,
    queryFn: () => browserGateway.fileLink(kind, id ?? ''),
    enabled: id !== null,
    staleTime: EXPIRED_AFTER_MS,
    gcTime: EXPIRED_AFTER_MS,
    // A plain link (a download, a document opened in a new tab) is used whenever it is clicked: keep it valid.
    refetchInterval: keepFresh ? 45_000 : false,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { dataUpdatedAt, refetch } = query;
  const renew = useCallback((): boolean => {
    if (Date.now() - dataUpdatedAt < EXPIRED_AFTER_MS) return false;
    void refetch();
    return true;
  }, [dataUpdatedAt, refetch]);
  return { url: query.data ?? null, failed: query.isError || (query.isSuccess && query.data === null), renew };
}
