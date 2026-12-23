'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { useProfileActions } from '@/hooks/use-profile-actions';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { changeWords } from '@/lib/profile';
import { gatewayKeys } from '@/lib/query-keys';
import type { ProfileChange } from '@/schemas/profile.schema';

/** Shown before the older ones are folded away. */
const SHOWN = 10;

/** What agents changed, behind one quiet link: there is nothing to approve, only something to take back if it is wrong. */
export function AgentChanges() {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const query = useQuery({ queryKey: gatewayKeys.profileChanges(), queryFn: () => browserGateway.profileChanges() });
  const items = query.data?.items ?? [];
  if (items.length === 0) return null;
  if (!open) {
    return (
      <div>
        <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-expanded={false} onClick={() => { setOpen(true); }}>
          See changes your agents made
        </Button>
      </div>
    );
  }
  return (
    <Module title="Changes your agents made" aside={<Button type="button" size="sm" className="text-ink" onClick={() => { setOpen(false); }}>Close</Button>}>
      <ul>
        {(all ? items : items.slice(0, SHOWN)).map((change) => (
          <ChangeRow key={change.id} change={change} />
        ))}
      </ul>
      {!all && items.length > SHOWN ? (
        <div className="border-t border-line-soft px-4 py-1.5">
          <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" onClick={() => { setAll(true); }}>
            Show {items.length - SHOWN} older {items.length - SHOWN === 1 ? 'change' : 'changes'}
          </Button>
        </div>
      ) : null}
    </Module>
  );
}

function ChangeRow({ change }: { change: ProfileChange }) {
  const { undo } = useProfileActions();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const { what, how } = changeWords(change);
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-0.5 border-t border-line-soft px-4 py-2 first:border-t-0">
      <div className="min-w-0 flex-1 basis-72">
        <p className="text-sm [overflow-wrap:anywhere]">
          <span className="font-bold">{what}</span> {how}
        </p>
        <p className="text-[0.8125rem] text-muted [overflow-wrap:anywhere]">
          {change.ownerSaid ? <>You said: “{change.ownerSaid}” </> : 'Your agent filled this in from what it knew. '}
          {change.agentName ? `${change.agentName}, ` : ''}
          <TimeAgo iso={change.at} />
        </p>
        {result && !result.ok ? <p role="alert" className="text-[0.8125rem] text-red-deep">{result.message}</p> : null}
      </div>
      {change.undone ? (
        <span className="text-[0.8125rem] leading-8 text-muted">Changed back</span>
      ) : (
        <Button
          type="button"
          variant="text"
          size="text"
          className="min-h-8 text-[0.8125rem]"
          aria-label={`Undo the change to: ${what}`}
          disabled={pending}
          onClick={() => {
            startTransition(async () => {
              setResult(await undo(change.id));
            });
          }}
        >
          Undo
        </Button>
      )}
    </li>
  );
}
