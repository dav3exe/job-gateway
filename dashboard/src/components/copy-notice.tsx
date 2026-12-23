'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useAccountClient, usePaired } from '@/components/data-source';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { copyChanges, dismissCopyChange } from '@/lib/hosted-client';
import { safeHref } from '@/lib/job-view';
import { accountKeys, gatewayKeys } from '@/lib/query-keys';
import type { RefusedChange } from '@/schemas/account.schema';

/** While a change waits, look again this often, but only for a while: a gateway that is off can take days. */
const LOOK_AGAIN_MS = 60_000;
const LOOK_FOR_MS = 15 * 60_000;

/** What the owner did, by the kind the gateway was asked to do. */
const DID: Record<string, string> = {
  'job.update': 'Your change to a job',
  'job.outcome': 'Your answer about an application',
  'draft.approve': 'Your approval of a draft',
  'draft.changes': 'The draft you sent back',
  'site.add': 'The website you added',
  'site.update': 'Your change to a website',
  'site.sweep': 'The sweep you asked for',
  'site.remove': 'The website you removed',
  instructions: 'Your change to the instructions',
};

/** What their agent did here while the gateway was away. */
const AGENT_DID: Record<string, string> = {
  'job.report': 'A job your agent found',
  'job.update': 'Your agent’s change to a job',
  'job.outcome': 'An answer your agent recorded',
  'draft.save': 'A draft your agent wrote',
  'draft.form': 'A form your agent filled in',
  'draft.sent': 'An application your agent sent',
  'site.add': 'A website your agent added',
  'site.update': 'Your agent’s change to a website',
};

/**
 * Above every page that shows a gateway's copy, and only when there is something to say: this browser's own gateway
 * does not answer, changes wait for the gateway, or it refused some. How old the copy is
 * stays in the top bar.
 */
export function CopyNotice() {
  const paired = usePaired();
  const client = useQueryClient();
  const accountClient = useAccountClient();
  const changes = useQuery({
    queryKey: gatewayKeys.copyChanges(),
    queryFn: copyChanges,
    refetchInterval: ({ state: { data } }) => (data?.newestAt && Date.now() - Date.parse(data.newestAt) < LOOK_FOR_MS ? LOOK_AGAIN_MS : false),
  });
  const waiting = changes.data?.waiting ?? 0;
  const refused = changes.data?.refused ?? [];

  // The gateway took some in, so everything here is newer than what the page shows.
  const before = useRef(0);
  useEffect(() => {
    if (waiting < before.current) {
      void client.invalidateQueries({ queryKey: gatewayKeys.all });
      void accountClient.invalidateQueries({ queryKey: accountKeys.gateways() });
    }
    before.current = waiting;
  }, [waiting, client, accountClient]);

  if (!paired && waiting === 0 && refused.length === 0) return null;
  return (
    <div className="page-shell flex flex-col">
      {paired || waiting > 0 ? (
        <div role="status" className="module px-4 py-2.5 text-[0.8125rem]">
          <p className="max-w-[70ch]">
            {paired ? 'Your gateway is off, so these are the website jobs it last copied to your account. Everything comes back by itself once it answers. ' : null}
            {waiting > 0 ? (
              <>
                <b className="num">{waiting === 1 ? '1 change waits' : `${String(waiting)} changes wait`}</b> for your gateway. While its computer is on, it picks up approvals within a few minutes and other changes within an hour.
              </>
            ) : null}
          </p>
        </div>
      ) : null}
      {refused.length > 0 ? (
        <Module title="Your gateway did not do this">
          <ul>
            {refused.map((change) => (
              <Refused key={change.id} change={change} />
            ))}
          </ul>
        </Module>
      ) : null}
    </div>
  );
}

function Refused({ change }: { change: RefusedChange }) {
  const client = useQueryClient();
  const dismiss = useMutation({
    mutationFn: () => dismissCopyChange(change.id),
    onSettled: () => client.invalidateQueries({ queryKey: gatewayKeys.copyChanges() }),
  });
  const did = change.by === 'agent' ? (AGENT_DID[change.kind] ?? 'Something your agent did') : (DID[change.kind] ?? 'Your change');
  const href = change.url ? safeHref(change.url) : null;
  return (
    <li className="flex items-start justify-between gap-x-4 border-b border-line-soft px-4 py-3 text-[0.8125rem] last:border-b-0">
      <div className="min-w-0">
        <p className="[overflow-wrap:anywhere]">
          <b>{did}:</b> {change.message}
        </p>
        <p className="flex min-w-0 flex-wrap gap-x-2 text-xs text-muted">
          <TimeAgo iso={change.at} />
          {href ? (
            <a href={href} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate underline underline-offset-2">
              {href.replace(/^https?:\/\/(www\.)?/, '')}
            </a>
          ) : null}
        </p>
        <p role="alert" className="text-xs text-red empty:hidden">
          {dismiss.error?.message}
        </p>
      </div>
      <Button type="button" size="icon" aria-label={`Dismiss: ${did}`} disabled={dismiss.isPending} onClick={() => dismiss.mutate()}>
        <X aria-hidden className="size-4" strokeWidth={1.5} />
      </Button>
    </li>
  );
}
