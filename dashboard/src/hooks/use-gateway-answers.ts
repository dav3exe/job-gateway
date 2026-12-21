'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';

/** A gateway that is off is asked again this often, so the pages go back to it by themselves. */
const ASK_AGAIN_MS = 15_000;
/** One that just answered gets a second chance: restarting it, or one slow moment, must not swap the page. */
const SECOND_CHANCE_MS = 3_000;

const isTyping = (): boolean => document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement;

/**
 * Whether this browser's gateway answers; undefined until it was asked. While it runs, the minute refresh
 * (AutoRefresh) asks again with everything else. A change waits while the owner is typing: the page they are on
 * would be replaced, and their words with it.
 */
export function useGatewayAnswers(enabled: boolean): boolean | undefined {
  const { data } = useQuery({
    queryKey: gatewayKeys.answering(),
    queryFn: async ({ client }) => {
      const before = client.getQueryData<boolean>(gatewayKeys.answering());
      if (await browserGateway.reachable()) return true;
      if (before !== true) return false;
      await new Promise((resolve) => setTimeout(resolve, SECOND_CHANCE_MS));
      return browserGateway.reachable();
    },
    enabled,
    refetchInterval: (query) => (query.state.data === false ? ASK_AGAIN_MS : false),
  });
  const [shown, setShown] = useState<boolean>();

  useEffect(() => {
    if (data === undefined || data === shown) return;
    // After the event that ends the typing, when the next field has the focus already.
    let timer: ReturnType<typeof setTimeout>;
    const apply = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!isTyping()) setShown(data);
      }, 0);
    };
    apply();
    document.addEventListener('focusout', apply);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('focusout', apply);
    };
  }, [data, shown]);

  return enabled ? (shown ?? data) : undefined;
}
