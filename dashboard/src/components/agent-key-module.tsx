'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Module } from '@/components/module';
import { Skel } from '@/components/skeleton';
import { RetryButton } from '@/components/retry-button';
import { Button } from '@/components/ui/button';
import { formatFull } from '@/lib/format';
import { agentInstructions } from '@/lib/hosted-agent-guide';
import { makeAgentKey, readAgentKey, removeAgentKey } from '@/lib/hosted-client';
import { accountKeys, gatewayKeys } from '@/lib/query-keys';

/** The key an agent works with on our server: for an account without a gateway (M1-2), or while its gateway is away. */
export function AgentKeyModule({ away = false, className }: { away?: boolean; className?: string }) {
  const client = useQueryClient();
  const current = useQuery({ queryKey: accountKeys.agentKey(), queryFn: readAgentKey });
  // The setup steps count the key too.
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: accountKeys.agentKey() }), client.invalidateQueries({ queryKey: gatewayKeys.onboarding() })]);
  /** Which of the two that stop the agent is being confirmed. */
  const [confirming, setConfirming] = useState<'replace' | 'remove' | null>(null);
  const make = useMutation({
    mutationFn: makeAgentKey,
    onSuccess: () => {
      setConfirming(null);
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: removeAgentKey,
    onSuccess: () => {
      setConfirming(null);
      make.reset();
      return refresh();
    },
  });
  const busy = make.isPending || remove.isPending;
  const error = make.error ?? remove.error;

  return (
    <Module id="agent-key" title="Agent key" className={className}>
      <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
        {away ? (
          <p className="max-w-[70ch]">
            <strong>Your gateway has not been in touch for a day.</strong> Until it is back, an agent can search your websites with this key. Once the gateway is back, what the agent found and
            drafted goes to it, and this key stops working while the gateway is on.
          </p>
        ) : null}
        <p className="max-w-[70ch] text-muted">The agent has to run somewhere: on a computer that is on, or as a scheduled task in an AI app that runs online.</p>
        {current.isPending ? (
          <div role="status" aria-busy="true" className="flex flex-col gap-3">
            <span className="sr-only">Loading your agent key</span>
            <Skel className="h-3.5 w-48" />
            <Skel className="h-3.5 w-56" />
            <Skel className="h-9 w-28" />
          </div>
        ) : current.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-muted">
            <p>Your agent key could not be checked.</p>
            <RetryButton onRetry={() => current.refetch()} />
          </div>
        ) : current.data === null ? (
          <>
            <p className="max-w-[70ch]">
              Make a key, then paste the instructions into your agent (Claude Code, for example). It can search your websites, record jobs and write drafts. It cannot
              approve drafts or change your instructions.            </p>
            <div>
              <Button type="button" variant="primary" disabled={busy} aria-busy={busy} onClick={() => make.mutate()}>
                {make.isPending ? 'Making the key…' : 'Make an agent key'}
              </Button>
            </div>
          </>
        ) : (
          <>
            {make.data ? <NewKey agentKey={make.data} /> : null}
            <dl className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[9rem_1fr]">
              <dt className="text-muted">Key made</dt>
              <dd className="num mb-1.5 sm:mb-0">{formatFull(current.data.madeAt)}</dd>
              <dt className="text-muted">Last run</dt>
              <dd className="num mb-1.5 sm:mb-0">{current.data.lastRunAt ? formatFull(current.data.lastRunAt) : 'Not yet'}</dd>
              <dt className="text-muted">Runs</dt>
              <dd>
                {current.data.runsPerDay === 1 ? 'Runs once a day for up to an hour, or twice a day if any website is set to every 12 hours.' : 'Two a day, up to an hour each.'}
                {current.data.nextRunAt ? ` The next can start ${formatFull(current.data.nextRunAt)}.` : null}
              </dd>
            </dl>
            {confirming ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="w-full max-w-[70ch]">
                  {confirming === 'replace'
                    ? 'Your agent stops until you give it the new instructions. Your jobs and websites stay.'
                    : 'Your agent stops at once. Your jobs and websites stay.'}
                </p>
                <Button type="button" disabled={busy} aria-busy={busy} onClick={() => (confirming === 'replace' ? make.mutate() : remove.mutate())}>
                  {confirming === 'replace' ? 'Make a new key' : 'Remove the key'}
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(null)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => setConfirming('replace')}>
                  New key…
                </Button>
                <Button type="button" onClick={() => setConfirming('remove')}>
                  Remove…
                </Button>
              </div>
            )}
          </>
        )}
        <p role="alert" className="text-red empty:hidden">
          {error?.message}
        </p>
      </div>
    </Module>
  );
}

/** The instructions with the new key in them. Only this page load has the key, so it says so. */
function NewKey({ agentKey }: { agentKey: string }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const text = agentInstructions(window.location.origin, agentKey);
  return (
    <div className="flex flex-col gap-2 border-b border-line-soft pb-3">
      <p className="max-w-[70ch]">
        <strong>Your key is ready.</strong> Copy the instructions now and paste them into your agent: the key is in them and is not shown again. Keep them private.
      </p>
      <div>
        <Button
          type="button"
          variant="primary"
          onClick={() => {
            navigator.clipboard.writeText(text).then(
              () => setCopied('yes'),
              () => setCopied('failed'),
            );
          }}
        >
          {copied === 'yes' ? <Check aria-hidden className="size-4" strokeWidth={1.5} /> : <Copy aria-hidden className="size-4" strokeWidth={1.5} />}
          Copy agent instructions
        </Button>
      </div>
      <p role="status" className="text-muted empty:hidden">
        {copied === 'yes' ? 'Copied. Paste it into your agent.' : copied === 'failed' ? 'The browser did not allow copying. Select the text below and copy it.' : null}
      </p>
      {copied === 'failed' ? (
        <textarea readOnly aria-label="Agent instructions" value={text} rows={10} className="w-full border border-line p-2 font-mono text-xs" onFocus={(event) => event.currentTarget.select()} />
      ) : null}
    </div>
  );
}
