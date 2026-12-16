'use client';

import { RetryButton } from '@/components/retry-button';
import { GatewayError } from '@/lib/gateway-core';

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
              : 'Something went wrong while reading from the gateway.'}
        </p>
        <RetryButton onRetry={onRetry} />
      </div>
    </section>
  );
}
