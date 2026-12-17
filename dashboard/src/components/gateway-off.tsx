'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useAccounts, usePaired, useSavedGateways } from '@/components/data-source';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { RetryButton } from '@/components/retry-button';
import { TimeAgo } from '@/components/time-ago';
import { readPairing } from '@/lib/gateway-pairing';
import { gatewayKeys } from '@/lib/query-keys';

/** When our server last heard of the gateway: this browser's own when it is paired, otherwise the latest. */
function LastSeen() {
  const saved = useSavedGateways(useAccounts());
  const gatewayId = usePaired() ? readPairing()?.gatewayId : undefined;
  const gateway = gatewayId ? saved.data?.find((item) => item.gatewayId === gatewayId) : saved.data?.[0];
  if (!gateway) return null;
  return (
    <p className="font-bold">
      Last seen <TimeAgo iso={gateway.lastSeenAt} />
    </p>
  );
}

/**
 * In place of a page that has nothing to show without the gateway, in the same words on each: that it is off, when it
 * was last seen and how to start it. A phone cannot tell whether it is off, so there it says where the page works.
 */
export function GatewayOff({ title }: { title: string }) {
  const paired = usePaired();
  const client = useQueryClient();
  return (
    <div className="page-shell flex flex-col">
      <PageHeader title={title}>{paired ? 'This page reads your gateway, and it is off.' : 'This page works on the computer that runs your gateway.'}</PageHeader>
      <Module title={paired ? 'Your gateway is off' : 'Your gateway'} className="max-w-4xl">
        <div className="flex flex-col items-start gap-3 px-4 py-3 text-[0.8125rem]">
          <LastSeen />
          <p className="max-w-[70ch]">
            {paired
              ? 'Open the Job Gateway app on this computer to start it. This page comes back by itself once it answers.'
              : 'Your chats, messages and emails stay on that computer, so they do not show here. Open this page there to read them.'}
          </p>
          {paired ? (
            <>
              <p className="max-w-[70ch] text-xs text-muted">
                If the app is open already, check that your browser lets this site reach apps on this device (the icon at the left of the address bar). If you run the gateway yourself, start it in a terminal in its folder (<code className="num">npm.cmd run dev</code> on Windows).
              </p>
              <RetryButton onRetry={() => client.refetchQueries({ queryKey: gatewayKeys.answering() })} />
            </>
          ) : null}
        </div>
      </Module>
    </div>
  );
}
