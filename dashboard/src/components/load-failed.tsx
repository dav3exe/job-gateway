'use client';

import { useAccounts, useSavedGateways } from '@/components/data-source';
import { RetryButton } from '@/components/retry-button';
import { TimeAgo } from '@/components/time-ago';
import { GatewayError } from '@/lib/gateway-core';
import { readPairing } from '@/lib/gateway-pairing';

/** When the dashboard last reached the gateway this browser is paired with; our server remembers it (accounts only). */
function LastSeen() {
  const saved = useSavedGateways(useAccounts());
  const gatewayId = readPairing()?.gatewayId;
  const gateway = saved.data?.find((item) => item.gatewayId === gatewayId) ?? null;
  if (!gateway) return null;
  return (
    <p className="text-muted">
      Last seen <TimeAgo iso={gateway.lastSeenAt} />. Your jobs, chats and emails are on that computer and show here again once it answers.
    </p>
  );
}

/**
 * A page whose gateway data could not be read in the browser: the gateway's own words when it gave
 * some, and Try again, which reads it again in place.
 */
export function LoadFailed({ error, onRetry }: { error: unknown; onRetry: () => Promise<unknown> }) {
  const down = error instanceof GatewayError && error.code === 'GATEWAY_DOWN';
  return (
    <section className="module mx-auto mt-6 max-w-xl" aria-labelledby="load-failed-heading">
      <h1 id="load-failed-heading" className="module-head">
        This page could not load its data
      </h1>
      <div role="alert" className="flex flex-col items-start gap-3 p-3 text-[0.8125rem]">
        <p>
          {down
            ? 'The gateway on this computer is not answering. Open the Job Gateway app, or start it in a terminal in the gateway folder (npm.cmd run dev on Windows), then try again.'
            : error instanceof GatewayError
              ? error.message
              : 'Something went wrong while reading your data.'}
        </p>
        {down ? <LastSeen /> : null}
        <RetryButton onRetry={onRetry} />
      </div>
    </section>
  );
}
