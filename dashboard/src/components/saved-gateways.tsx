'use client';

import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useAccountClient, useSavedGateways } from '@/components/data-source';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { removeSavedGateway } from '@/lib/hosted-client';
import { accountKeys } from '@/lib/query-keys';
import type { SavedGatewayDto } from '@/schemas/account.schema';

/** The account's gateways that this browser cannot read: when each was last seen, and a way to let one go. */
export function SavedGateways() {
  const saved = useSavedGateways(true);
  if (!saved.data?.length) return null;
  return (
    <Module title="Already in your account" className="max-w-4xl">
      <p className="max-w-[70ch] px-4 pt-3 text-[0.8125rem] text-pretty">
        Everything is kept on the computer that runs your gateway. Open this page there, in Chrome or Edge, and pair the browser below to see it.
      </p>
      <ul className="mt-2">
        {saved.data.map((gateway) => (
          <SavedGateway key={gateway.id} gateway={gateway} />
        ))}
      </ul>
    </Module>
  );
}

function SavedGateway({ gateway }: { gateway: SavedGatewayDto }) {
  const client = useAccountClient();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => removeSavedGateway(gateway.id),
    onSuccess: () => client.invalidateQueries({ queryKey: accountKeys.gateways() }),
  });
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line-soft px-4 py-3 text-[0.8125rem]">
      <p className="min-w-0">
        <span className="font-bold">
          Last seen <TimeAgo iso={gateway.lastSeenAt} />
        </span>
        <span className="block text-xs text-muted">from {gateway.name}</span>
      </p>
      {confirming ? (
        <div className="flex basis-full flex-wrap items-center gap-2">
          <p className="w-full max-w-[70ch]">
            Remove this gateway from your account? Its agent stops within about a day while that computer is online (8 days at most), and nothing there is deleted.{' '}
            {gateway.copy?.syncedAt
              ? 'The website jobs it copied here stay, and with no gateway left this dashboard carries on with them.'
              : 'With no gateway left, this dashboard searches job websites only.'}
          </p>
          <Button type="button" autoFocus disabled={remove.isPending} aria-busy={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Removing…' : 'Remove'}
          </Button>
          <Button type="button" variant="ghost" disabled={remove.isPending} onClick={() => setConfirming(false)}>
            Keep
          </Button>
          <p role="alert" className="text-red empty:hidden">
            {remove.error?.message}
          </p>
        </div>
      ) : (
        <Button type="button" size="sm" onClick={() => setConfirming(true)}>
          Not using it any more…
        </Button>
      )}
    </li>
  );
}
