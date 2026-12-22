'use client';

import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useId, useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { SourcePicture } from '@/components/source-picture';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { emailServiceOf } from '@/lib/email-service';
import { browserGateway } from '@/lib/gateway-browser';
import { inboxCheckedAt, inboxIsOn, inboxProblem, inboxUse } from '@/lib/inboxes';
import { gatewayKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import type { EmailInbox } from '@/schemas/gateway.schema';
import { AddSourcePanel } from './add-source-panel';
import { EditInboxDetails } from './email-inbox-controls';
import { EmailInboxForm } from './email-inbox-form';
import { InboxUses, type InboxUse } from './inbox-uses';
import { InstructionsLink } from './instructions-link';
import { useSourceActions } from './use-source-actions';
import { WaitingCompanies } from './waiting-companies';

/** Inbox | Finds new jobs | Checks for replies | actions, once the list itself is 44 rem wide; narrower, the uses are said in words. */
const COLUMNS = {
  both: '@min-[44rem]:grid-cols-[minmax(0,1fr)_8rem_11rem_11rem]',
  alertsOnly: '@min-[44rem]:grid-cols-[minmax(0,1fr)_8rem_11rem]',
} as const;
const WIDE = 'hidden @min-[44rem]:flex';

type Status = { ok: boolean; message: string } | null;

/** The inboxes the gateway uses, what each is for, and who the owner is waiting to hear from. */
export function InboxesTab({ inboxes }: { inboxes: { items: EmailInbox[]; defaultSenders: string[] } | null }) {
  // A gateway from before the check for replies has no such route: the screen then leaves it out.
  const expected = useQuery({ queryKey: gatewayKeys.expectedReplies(), queryFn: () => browserGateway.expectedReplies().catch(() => null) });
  if (!inboxes) {
    return (
      <Module id="alert-inboxes" title="Your email inboxes" className="scroll-mt-4">
        <p className="px-4 py-3 text-[0.8125rem] text-red">Your inboxes could not be loaded. Restart the gateway so it picks up this feature, then reload this page.</p>
      </Module>
    );
  }
  const { items } = inboxes;
  const canCheckReplies = Boolean(expected.data) || items.some((inbox) => inbox.checkReplies !== undefined);
  const columns = canCheckReplies ? COLUMNS.both : COLUMNS.alertsOnly;
  return (
    <Module id="alert-inboxes" title="Your email inboxes" aside={<span className="num">{items.length === 1 ? '1 inbox' : `${String(items.length)} inboxes`}</span>} className="scroll-mt-4">
      <p className="max-w-[80ch] px-4 py-3 text-[0.8125rem] text-muted">
        {canCheckReplies
          ? 'Job Gateway can find new jobs in your job alert emails and check whether companies have replied to your applications.'
          : 'Job Gateway can find new jobs in your job alert emails.'}
        {items.length > 0 ? ' Press Edit to choose what it does with each inbox.' : ' Add the inbox those emails arrive in to start.'}
      </p>
      <AddSourcePanel id="add-inbox" label="Add an inbox" defaultOpen={items.length === 0}>
        <EmailInboxForm key={String(canCheckReplies)} defaultSenders={inboxes.defaultSenders} canCheckReplies={canCheckReplies} />
      </AddSourcePanel>
      {expected.data && items.some((inbox) => inbox.checkReplies) ? <WaitingCompanies items={expected.data.items} /> : null}
      {items.length > 0 ? (
        <div className="@container relative border-t border-line">
          <div aria-hidden className={cn('hidden items-end gap-x-4 px-4 py-2 text-[0.8125rem] leading-tight font-bold @min-[44rem]:grid', columns)}>
            <span>Inbox</span>
            <span>Finds new jobs</span>
            {canCheckReplies ? <span>Checks for replies to applications</span> : null}
          </div>
          <ul>
            {items.map((inbox) => (
              <InboxRow key={inbox.id} inbox={inbox} canCheckReplies={canCheckReplies} columns={columns} />
            ))}
          </ul>
        </div>
      ) : null}
      <p className="border-t border-line px-4 py-3 text-[0.8125rem] text-muted">
        Your emails stay unread, and Job Gateway never sends, moves or deletes them. Your agent can&apos;t see your password.
      </p>
    </Module>
  );
}

function OnOff({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cn(WIDE, 'items-center gap-1.5 text-sm', on ? 'font-bold' : 'text-muted')}>
      {on ? <Check className="size-3.5" strokeWidth={2.5} /> : null}
      {on ? 'On' : 'Off'}
    </span>
  );
}

function InboxRow({ inbox, canCheckReplies, columns }: { inbox: EmailInbox; canCheckReplies: boolean; columns: string }) {
  const panel = useId();
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const problem = inboxProblem(inbox);
  const checkedAt = inboxCheckedAt(inbox);
  const on = inboxIsOn(inbox);
  return (
    <li className="border-t border-line-soft">
      <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-2', columns)}>
        <div className="flex min-w-0 items-center gap-3">
          <SourcePicture platform="email" emailService={emailServiceOf(inbox.host, inbox.address)} decorative />
          <div className="min-w-0">
            <p className="text-sm font-bold [overflow-wrap:anywhere]">{inbox.address}</p>
            {/* The columns in words: shown when there is no room for them, and always what a screen reader gets. */}
            <p className="text-sm @min-[44rem]:sr-only">{inboxUse(inbox)}</p>
            <p className="num text-[0.8125rem] text-muted">
              {checkedAt ? (
                <>
                  {problem ? 'Last worked ' : 'Checked '}
                  <TimeAgo iso={checkedAt} />
                </>
              ) : on && !problem ? (
                'Not checked yet'
              ) : null}
              {inbox.jobCount ? `${checkedAt || (on && !problem) ? ' · ' : ''}${String(inbox.jobCount)} ${inbox.jobCount === 1 ? 'job' : 'jobs'} found` : ''}
            </p>
          </div>
        </div>
        <OnOff on={inbox.enabled} />
        {canCheckReplies ? <OnOff on={inbox.checkReplies === true} /> : null}
        <div className="flex flex-wrap justify-end gap-1.5">
          {problem ? <EditInboxDetails inbox={inbox} fixSignIn onSaved={setStatus} /> : null}
          <Button
            type="button"
            size="sm"
            aria-expanded={editing}
            aria-controls={editing ? panel : undefined}
            aria-label={`Edit ${inbox.address}`}
            onClick={() => {
              setEditing(!editing);
              setStatus(null);
            }}
          >
            Edit
          </Button>
        </div>
        {problem ? <p className="col-span-full pl-10 text-[0.8125rem] text-red-deep [overflow-wrap:anywhere]">{problem}</p> : null}
      </div>
      {editing ? (
        <EditInbox
          id={panel}
          inbox={inbox}
          canCheckReplies={canCheckReplies}
          onStatus={setStatus}
          onClose={() => {
            setEditing(false);
          }}
        />
      ) : null}
      <p role="status" className={cn('pr-4 pl-14 text-[0.8125rem]', status && 'pb-2.5', status && !status.ok ? 'text-red-deep' : 'text-muted')}>
        {status?.message}
      </p>
    </li>
  );
}

/** Opened under its row: the two choices, and under them what is changed less often. Nothing changes until Save. */
function EditInbox({ id, inbox, canCheckReplies, onStatus, onClose }: { id: string; inbox: EmailInbox; canCheckReplies: boolean; onStatus: (status: Status) => void; onClose: () => void }) {
  const { removeEmailInbox, setEmailInboxUse } = useSourceActions();
  const [use, setUse] = useState<InboxUse>({ alerts: inbox.enabled, replies: inbox.checkReplies === true });
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const save = () => {
    startTransition(async () => {
      const result = await setEmailInboxUse(inbox.id, canCheckReplies ? use : { alerts: use.alerts });
      onStatus(result);
      if (result.ok) onClose();
    });
  };
  const remove = () => {
    startTransition(async () => {
      // When it works, the row goes with the inbox.
      onStatus(await removeEmailInbox(inbox.id));
      setConfirming(false);
    });
  };

  return (
    <div id={id} role="group" aria-label={`Edit ${inbox.address}`} aria-busy={pending} className="mx-4 mb-3 border border-ink p-3.5">
      <InboxUses id={id} value={use} onChange={setUse} canCheckReplies={canCheckReplies} />
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-1.5">
          <Button type="button" aria-pressed disabled={pending} onClick={save}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
        </div>
        <EditInboxDetails inbox={inbox} onSaved={onStatus} />
        <span className="text-[0.8125rem]">
          <InstructionsLink forValue={`inbox:${inbox.id}`} instructions={inbox.instructions} sendPolicy={inbox.sendPolicy} name={inbox.address} />
        </span>
        <Button
          type="button"
          variant="text"
          size="text"
          className="min-h-9 text-[0.8125rem]"
          aria-label={`Remove ${inbox.address}`}
          disabled={pending || confirming}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Remove inbox
        </Button>
      </div>
      {confirming ? (
        <div role="alert" className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-soft pt-2.5">
          <p className="min-w-0 text-[0.8125rem] [overflow-wrap:anywhere]">Remove {inbox.address} and its saved password? The jobs found in it stay on your Jobs page.</p>
          <div className="flex gap-1.5">
            <Button type="button" size="sm" disabled={pending} onClick={remove}>
              Remove
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
