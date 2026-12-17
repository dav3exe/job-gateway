'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAccountClient, useAccounts, useDataSource, useSavedGateways } from '@/components/data-source';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { readPairing } from '@/lib/gateway-pairing';
import { startCopy, stopCopy } from '@/lib/hosted-client';
import { accountKeys, gatewayKeys } from '@/lib/query-keys';

/** The first sync takes seconds to minutes: look often while it runs. */
const FIRST_SYNC_POLL_MS = 4_000;

/**
 * The copy of website jobs this browser's gateway can keep in the account (M1-4), from both ends: the gateway's own
 * state, and which of the account's gateways the copy belongs to. Null where there is nothing to offer: no accounts,
 * or a gateway that runs from its code. `old` is a gateway from before this feature.
 */
function useGatewayCopy() {
  const accounts = useAccounts();
  const source = useDataSource();
  const enabled = accounts && source === 'gateway';
  const saved = useSavedGateways(enabled);
  const health = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => browserGateway.health(), enabled });
  const sync = useQuery({
    queryKey: gatewayKeys.websiteSync(),
    queryFn: () =>
      browserGateway.websiteSync().catch((error: unknown) => {
        if (error instanceof GatewayError && error.status === 404) return null;
        throw error;
      }),
    enabled,
    refetchInterval: ({ state: { data } }) => (data?.state === 'starting' && !data.problem ? FIRST_SYNC_POLL_MS : false),
  });
  if (!enabled || !saved.data || sync.data === undefined || sync.data?.available === false) return null;
  const gatewayId = readPairing()?.gatewayId ?? health.data?.gatewayId;
  const mine = saved.data.find((gateway) => gateway.gatewayId === gatewayId);
  if (!mine) return null;
  return {
    mine,
    other: saved.data.find((gateway) => gateway.copy && gateway.id !== mine.id) ?? null,
    old: sync.data === null,
    sync: sync.data,
    // Either end alone is a copy that was stopped on the other one, or never got going.
    on: mine.copy !== null && (sync.data?.state === 'starting' || sync.data?.state === 'on'),
  };
}

/** Whether to ask the owner about a copy at all: it was never made or stopped, and no other gateway has one. */
export function useCopyOffer(): boolean {
  const copy = useGatewayCopy();
  return copy !== null && !copy.old && !copy.other && !copy.mine.copy && copy.sync?.state === 'off';
}

/** On the Gateway page: asks the owner for the copy, shows how it is doing, and stops it. */
export function PhoneCopyModule({ className }: { className?: string }) {
  const copy = useGatewayCopy();
  const client = useQueryClient();
  const accountClient = useAccountClient();
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: gatewayKeys.websiteSync() }), accountClient.invalidateQueries({ queryKey: accountKeys.gateways() })]);
  const start = useMutation({
    mutationFn: async (id: string) => browserGateway.startWebsiteSync(await startCopy(id)),
    onSettled: refresh,
  });
  const syncedAt = copy?.sync?.syncedAt ?? null;

  // The first sync just ended on the gateway: the account's own list says so too.
  useEffect(() => {
    if (syncedAt) void accountClient.invalidateQueries({ queryKey: accountKeys.gateways() });
  }, [syncedAt, accountClient]);

  if (!copy) return null;
  const { mine, other, old, sync, on } = copy;
  return (
    <Module id="phone-copy" title="Website jobs on your phone" aside={on ? (syncedAt ? 'On' : 'Starting') : 'Off'} className={className}>
      <div className="flex max-w-prose flex-col gap-3 p-4 text-[0.8125rem]">
        {old ? (
          <p className="text-muted">Update the Job Gateway app to keep a copy of your website jobs in your account, and read them on your phone.</p>
        ) : other ? (
          <>
            <p>
              Another of your gateways keeps the copy now (paired from {other.name}, last seen <TimeAgo iso={other.lastSeenAt} />). Only one can. To use this gateway&apos;s website jobs instead, stop that one first.
            </p>
            <StopCopy id={other.id} onStopped={refresh} />
          </>
        ) : on ? (
          <>
            <p>
              {syncedAt ? (
                <>
                  Sign in to this website on your phone to see your website jobs and approve drafts. Last updated <TimeAgo iso={syncedAt} />.
                </>
              ) : (
                'Copying your website jobs to your account for the first time. You can leave this page.'
              )}
            </p>
            {sync?.problem ? (
              <p role="status" className="text-red">
                The last update did not work: {sync.problem} Your gateway tries again by itself.
              </p>
            ) : null}
            <p className="text-muted">Your chats, messages and emails are never copied.</p>
            <StopCopy id={mine.id} onStopped={refresh} alsoHere />
          </>
        ) : (
          <>
            <p>Keep a copy of your website jobs in your account, so you can see them and approve drafts on your phone, even when this computer is off.</p>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              <li>
                <b>Copied:</b> your job websites, the jobs found on them with their drafts, and your general and website instructions.
              </li>
              <li>
                <b>Never copied:</b> chats, messages and emails, or any job that came from them.
              </li>
            </ul>
            <p className="text-muted">You can stop it at any time, which deletes the copy.</p>
            <div>
              <Button type="button" disabled={start.isPending} aria-busy={start.isPending} onClick={() => start.mutate(mine.id)}>
                {start.isPending ? 'Starting…' : 'Keep a copy'}
              </Button>
            </div>
          </>
        )}
        <p role="alert" className="text-red empty:hidden">
          {on ? null : start.error?.message}
        </p>
      </div>
    </Module>
  );
}

/**
 * Stops a copy after asking. Our server first: that deletes the copy and ends the key, so if the gateway does not
 * hear of it here, it finds out at its next sync.
 */
function StopCopy({ id, onStopped, alsoHere = false }: { id: string; onStopped: () => Promise<unknown>; alsoHere?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const stop = useMutation({
    mutationFn: async () => {
      await stopCopy(id);
      if (alsoHere) await browserGateway.stopWebsiteSync().catch(() => undefined);
    },
    onSuccess: () => setConfirming(false),
    onSettled: onStopped,
  });
  if (!confirming) {
    return (
      <div>
        <Button type="button" size="sm" onClick={() => setConfirming(true)}>
          Stop and delete the copy…
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p>Delete the copy from your account? Changes made on it that the gateway has not taken in yet are lost. Nothing on the gateway&apos;s computer is deleted.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" autoFocus disabled={stop.isPending} aria-busy={stop.isPending} onClick={() => stop.mutate()}>
          {stop.isPending ? 'Deleting…' : 'Delete the copy'}
        </Button>
        <Button type="button" variant="ghost" disabled={stop.isPending} onClick={() => setConfirming(false)}>
          Keep it
        </Button>
      </div>
      <p role="alert" className="text-red empty:hidden">
        {stop.error?.message}
      </p>
    </div>
  );
}
