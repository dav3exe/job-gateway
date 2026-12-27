'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { useApprovalHolds } from '@/components/approval-holds';
import { ApprovalStatus } from '@/components/approval-status';
import { DraftCaptures } from '@/components/draft-capture';
import { checksAsNote, DraftChecks, hasMustFix } from '@/components/draft-checks';
import { FormField } from '@/components/form-field';
import { useJobActions } from '@/hooks/use-job-actions';
import { withDone, type Done } from '@/lib/done-notice';
import { formatFull } from '@/lib/format';
import { draftBackSchema, draftEditSchema, type DraftBackInput, type DraftEditInput } from '@/schemas/draft.schema';
import type { Draft, Job } from '@/schemas/gateway.schema';
import { checkWriting, mustFixMessage } from '@/shared/writing-checks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const CHANNELS: Record<string, string> = {
  email: 'Email',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  form: 'Application form',
  other: 'Other',
};

type Mode = 'read' | 'edit' | 'back';
type Result = { ok: boolean; message: string } | null;

interface DraftPanelProps {
  jobId: string;
  draft: Draft;
  /**
   * `detail` (default): inside a job's details, read first, then Approve, Edit or Send back.
   * `approval`: one of the drafts waiting on the Agent page; it names the job it is for, its text is
   * open for editing at once, and the choices are "Approve and let it send" and "Ask for changes".
   */
  variant?: 'detail' | 'approval';
  /** The job this draft is for, linked to it (approval variant). */
  forJob?: { title: string; href: string; company?: string | null; place?: string | null; foundIn?: string; why?: string | null };
  /** Another control is the view's one primary (red) button, for example an earlier draft in the list. */
  quiet?: boolean;
  /** Unfolded at first (approval variant). */
  open?: boolean;
  /** Why the draft needs nothing more, when they applied or wrote without it: shown in place of the buttons. */
  closed?: string | undefined;
  /** The Agent page's row, so it stays on screen once the draft leaves the waiting list. */
  keep?: { job: Job; index: number };
  /** Another draft is waiting (Agent page), so Approved offers to open it. */
  hasNext?: boolean;
}

/** Opens the first other draft in the list that still waits, and moves to it. */
function openNext(from: HTMLElement | null) {
  const next = [...(from?.parentElement?.querySelectorAll<HTMLDetailsElement>('details[name="drafts"]:not([data-approval])') ?? [])].find((draft) => draft !== from);
  if (!next) return;
  next.open = true;
  next.querySelector('summary')?.focus();
}

/**
 * The message your agent wrote for this job, and your decision on it. Approve sends exactly this
 * version to the agent after a few seconds in which you can undo it (approval-holds.tsx); Edit lets you change it first; Send back asks the agent to rewrite it.
 * The parent keys this by job only, so when the agent saves a new version the panel stays mounted:
 * the edit form takes the new text and closes, and a message saying why (for example a refused
 * approval of the old version) stays on screen.
 */
export function DraftPanel({ jobId, draft, variant = 'detail', forJob, quiet = false, open = false, closed, keep, hasNext = false }: DraftPanelProps) {
  const [mode, setMode] = useState<Mode>('read');
  const [result, setResult] = useState<Result>(null);
  const [pending, startTransition] = useTransition();
  const [seenVersion, setSeenVersion] = useState(draft.version);
  const { holds, start, undo, cancel } = useApprovalHolds();
  const held = holds[jobId];
  // What to show in place of the buttons. An older approval says nothing about a newer version.
  const approval =
    held && !closed && held.state !== 'failed' && (held.state !== 'approved' || draft.status === 'approved' || draft.version === held.version) ? held : undefined;
  const waiting = !closed && !approval && (draft.status === 'pending' || draft.status === 'changes_requested');
  const row = useRef<HTMLDetailsElement>(null);
  const idBase = `draft-${jobId}`;

  // A new version arrived: leave edit or send-back mode, so nothing typed for the old one goes out with it.
  if (draft.version !== seenVersion) {
    setSeenVersion(draft.version);
    setMode('read');
    // The approval form is always open, so say why anything typed has gone (the form resets below).
    if (variant === 'approval') setResult({ ok: true, message: 'Your agent saved a new version, shown here now. Check it before you approve.' });
  }

  const edit = useForm<DraftEditInput>({
    resolver: zodResolver(draftEditSchema),
    // defaultValues fill the fields in the first render (before the page's script runs);
    // values keep the form on the current draft when a new version arrives.
    defaultValues: { subject: draft.subject ?? '', text: draft.text ?? '' },
    values: { subject: draft.subject ?? '', text: draft.text ?? '' },
  });
  const back = useForm<DraftBackInput>({ resolver: zodResolver(draftBackSchema), defaultValues: { note: '' } });

  // `values` only updates the fields when the subject or text differ, so a new version that changes
  // only the recipient or channel would keep text typed for the old one. Reset both forms per version.
  const { reset: resetEdit } = edit;
  const { reset: resetBack } = back;
  const { subject: draftSubject, text: draftText, version: draftVersion } = draft;
  useEffect(() => {
    resetEdit({ subject: draftSubject ?? '', text: draftText ?? '' });
    resetBack({ note: '' });
  }, [draftVersion, draftSubject, draftText, resetEdit, resetBack]);

  const router = useRouter();
  const { approveDraft, sendDraftBack } = useJobActions();
  // Nothing is approved that you have not seen: a new version, or a job that needs no message now, ends the countdown.
  const stale = held?.state === 'holding' && (draft.version !== held.version || Boolean(closed));
  useEffect(() => {
    if (stale) cancel(jobId, 'This changed while it was counting down, so nothing was approved. Check it first.');
  }, [stale, jobId, cancel]);

  /** Starts the countdown. Text the gateway would refuse is refused now, not after the countdown. */
  const approve = (edits?: DraftEditInput) => {
    setResult(null);
    const checks = checkWriting({ text: edits?.text ?? draft.text ?? '', subject: edits ? (edits.subject ?? null) : draft.subject, channel: draft.channel });
    if (hasMustFix(checks)) {
      setResult({ ok: false, message: mustFixMessage(checks) });
      return;
    }
    setMode('read');
    start(jobId, { version: draft.version, edits, keep }, () => approveDraft(jobId, draft.version, edits));
  };
  const onUndo = () => {
    const edits = held?.edits;
    undo(jobId);
    // What you had changed is still there to change or approve.
    if (edits) {
      edit.setValue('text', edits.text);
      edit.setValue('subject', edits.subject ?? '');
      if (variant === 'detail') setMode('edit');
    }
    setResult({ ok: true, message: 'Not approved. It is still waiting for you.' });
  };
  const said: Result = held?.state === 'failed' && !result ? { ok: false, message: held.message ?? 'Could not approve the draft.' } : result;

  /**
   * `done` (approval variant): the draft leaves the waiting list once this succeeds, taking this panel
   * with it, so the page's own status line says what happened instead.
   */
  const run = (action: () => Promise<{ ok: boolean; message: string }>, done?: Done) => {
    setResult(null);
    startTransition(async () => {
      const outcome = await action();
      setResult(outcome);
      if (outcome.ok) setMode('read');
      if (outcome.ok && done && variant === 'approval') router.replace(withDone(done), { scroll: false });
    });
  };

  const onApproveEdited = edit.handleSubmit((values) => {
    approve(values);
  });
  const onSendBack = back.handleSubmit((values) => {
    run(() => sendDraftBack(jobId, draft.version, values), 'sent-back');
  });
  // Approval variant: the text is edited in place; only changed text is sent as your version.
  const onApproveInPlace = edit.handleSubmit((values) => {
    const changed = values.text !== (draft.text ?? '') || (values.subject ?? '') !== (draft.subject ?? '');
    approve(changed ? values : undefined);
  });

  const showSubject = draft.channel === 'email' || Boolean(draft.subject);
  // Findings matter while the draft waits for you; after approval or sending they are history.
  const checks = waiting ? draft.checks : [];
  // A website form is approved only once you can see what your agent entered in it (the gateway says the same).
  const isForm = draft.channel === 'form';
  const formMissing = waiting && isForm && !draft.captures.some((capture) => capture.stage === 'before_submit');
  const blocked = hasMustFix(checks) || formMissing;
  const sendBackWithChecks = () => {
    setResult(null);
    back.setValue('note', checksAsNote(checks), { shouldValidate: true });
    setMode('back');
  };

  if (variant === 'approval') {
    return (
      // One name for all of them: opening a draft closes the one before it. What was typed stays.
      <details ref={row} name="drafts" data-approval={approval?.state} open={open} className="border-b border-line-soft last:border-b-0" aria-labelledby={`${idBase}-title`}>
        <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 transition-colors duration-150 ease-out hover:bg-paper [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span id={`${idBase}-title`} className="block truncate text-[0.8125rem] font-bold">{forJob?.title ?? 'A job'}</span>
            <span className="block truncate text-xs text-muted">
              {forJob?.company ? `${forJob.company} · ` : ''}
              {draft.channel ? (CHANNELS[draft.channel] ?? draft.channel) : 'Message'}
              {draft.to ? ` to ${draft.to}` : ''}
            </span>
          </span>
          <ChevronDown aria-hidden className="fold-chevron size-4.5 shrink-0 text-muted" strokeWidth={1.75} />
        </summary>
        {/* The draft, with what the owner needs to judge it beside it (above it on a phone). */}
        <div className="grid grid-cols-1 gap-x-8 gap-y-5 px-5 pt-1 pb-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {forJob ? (
          <div className="text-[0.8125rem] lg:order-last lg:border-l lg:border-line-soft lg:pl-8">
            <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-2.5 lg:grid-cols-1">
              {([['Company', forJob.company], ['Where', forJob.place], ['Found on', forJob.foundIn], ['Why your agent picked it', forJob.why]] as const).map(([label, value]) =>
                value ? (
                  <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            <Link href={forJob.href} className="font-medium underline">
              Read the job post
            </Link>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col gap-3">

        {approval ? (
          <ApprovalStatus hold={approval} to={draft.to} onUndo={onUndo} onNext={hasNext ? () => { openNext(row.current); } : undefined} />
        ) : mode === 'back' ? (
          <>
            <p className="max-h-40 overflow-y-auto overscroll-contain bg-paper p-2 text-[0.8125rem] leading-relaxed whitespace-pre-line">{draft.text}</p>
            <form onSubmit={(event) => void onSendBack(event)} noValidate className="flex flex-col gap-2">
              <FormField id={`${idBase}-note`} label="What should your agent change?" error={back.formState.errors.note?.message}>
                {(control) => <Textarea {...control} rows={3} className="resize-y" {...back.register('note')} />}
              </FormField>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={pending} aria-busy={pending}>
                  {pending ? 'Sending…' : 'Ask for changes'}
                </Button>
                <Button type="button" disabled={pending} onClick={() => { setMode('read'); }}>
                  Cancel
                </Button>
              </div>
            </form>
          </>
        ) : (
          <form onSubmit={(event) => void onApproveInPlace(event)} noValidate className="flex flex-col gap-2">
            {showSubject ? (
              <FormField id={`${idBase}-subject`} label="Subject" error={edit.formState.errors.subject?.message}>
                {(control) => <Input {...control} type="text" {...edit.register('subject')} />}
              </FormField>
            ) : null}
            <FormField id={`${idBase}-text`} label="Message" hint="You can change it. Your agent sends exactly what is written here." error={edit.formState.errors.text?.message}>
              {(control) => <Textarea {...control} rows={6} className="field-sizing-content max-h-[26rem] min-h-32 resize-y" {...edit.register('text')} />}
            </FormField>
            <DraftChecks checks={checks} onSendBack={sendBackWithChecks} disabled={pending} />
            {isForm ? <DraftCaptures captures={draft.captures} waiting={waiting} /> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant={quiet ? 'default' : 'primary'} disabled={pending || formMissing}>
                Approve and let it send
              </Button>
              <Button type="button" disabled={pending} onClick={() => { setResult(null); setMode('back'); }}>
                Ask for changes
              </Button>
            </div>
          </form>
        )}

        <p role="status" className={`text-xs empty:hidden ${said && !said.ok ? 'text-red' : 'text-muted'}`}>
          {said?.message}
        </p>
        </div>
        </div>
      </details>
    );
  }

  return (
    <section aria-labelledby={`${idBase}-title`} className={`flex flex-col gap-3 border border-line p-5 ${closed ? '' : 'border-t-[3px] border-t-red'}`}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h4 id={`${idBase}-title`} className="text-[0.8125rem] font-bold">
          Message from your agent
        </h4>
        <span className="text-xs text-muted">
          {closed
            ? 'Closed'
            : approval && draft.status !== 'approved'
              ? approval.state === 'approved' ? 'Approved' : 'Approving'
              : draft.status === 'pending'
              ? 'Waiting for you'
              : draft.status === 'changes_requested'
                ? 'Sent back, waiting for a new version'
                : draft.status === 'approved'
                  ? `Approved ${draft.approvedAt ? formatFull(draft.approvedAt) : ''}, waiting for your agent to send it`
                  : `Sent ${draft.sentAt ? formatFull(draft.sentAt) : ''}`}
        </span>
      </div>

      {closed ? <p className="text-[0.8125rem]">{closed}</p> : null}

      <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-0.5 text-[0.8125rem]">
        <dt className="text-muted">Via</dt>
        <dd>{draft.channel ? (CHANNELS[draft.channel] ?? draft.channel) : 'Not said'}</dd>
        <dt className="text-muted">To</dt>
        <dd className="break-all">{draft.to ?? 'Not said'}</dd>
        {showSubject && mode !== 'edit' ? (
          <>
            <dt className="text-muted">Subject</dt>
            <dd>{approval?.edits ? (approval.edits.subject || 'None') : (draft.subject ?? 'None')}</dd>
          </>
        ) : null}
      </dl>

      {!closed && draft.status === 'changes_requested' && draft.note ? (
        <p className="bg-paper p-2 text-[0.8125rem]">
          <span className="font-bold">You asked: </span>
          {draft.note}
        </p>
      ) : null}

      {mode === 'edit' && !closed && !approval ? (
        <form onSubmit={(event) => void onApproveEdited(event)} noValidate className="flex flex-col gap-2">
          {showSubject ? (
            <FormField id={`${idBase}-subject`} label="Subject" error={edit.formState.errors.subject?.message}>
              {(control) => <Input {...control} type="text" {...edit.register('subject')} />}
            </FormField>
          ) : null}
          <FormField id={`${idBase}-text`} label="Message" hint="Your agent sends exactly what is written here." error={edit.formState.errors.text?.message}>
            {(control) => <Textarea {...control} rows={6} className="field-sizing-content max-h-[26rem] min-h-32 resize-y" {...edit.register('text')} />}
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={pending}>
              Approve my version
            </Button>
            <Button type="button" disabled={pending} onClick={() => { setMode('read'); }}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <p className="max-h-60 overflow-y-auto overscroll-contain bg-paper p-2 text-[0.8125rem] leading-relaxed whitespace-pre-line">{approval?.edits?.text ?? draft.text}</p>
      )}

      {mode !== 'back' ? (
        <DraftChecks checks={checks} onSendBack={draft.status === 'pending' && mode === 'read' ? sendBackWithChecks : undefined} disabled={pending} />
      ) : null}

      {isForm || draft.captures.length > 0 ? <DraftCaptures captures={draft.captures} waiting={waiting} /> : null}

      {mode === 'back' && !closed && !approval ? (
        <form onSubmit={(event) => void onSendBack(event)} noValidate className="flex flex-col gap-2">
          <FormField id={`${idBase}-note`} label="What should the agent change?" error={back.formState.errors.note?.message}>
            {(control) => <Textarea {...control} rows={3} className="resize-y" {...back.register('note')} />}
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? 'Sending back…' : 'Send back'}
            </Button>
            <Button type="button" disabled={pending} onClick={() => { setMode('read'); }}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {approval ? <ApprovalStatus hold={approval} to={draft.to} onUndo={onUndo} /> : null}

      {waiting && mode === 'read' ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="primary"
            disabled={pending || blocked}
            aria-describedby={blocked ? `${idBase}-blocked` : undefined}
            onClick={() => {
              approve();
            }}
          >
            Approve
          </Button>
          <Button type="button" disabled={pending} onClick={() => { setResult(null); setMode('edit'); }}>
            Edit
          </Button>
          {draft.status === 'pending' ? (
            <Button type="button" disabled={pending} onClick={() => { setResult(null); setMode('back'); }}>
              Send back
            </Button>
          ) : null}
          {blocked ? (
            <p id={`${idBase}-blocked`} className="basis-full text-xs text-muted">
              {formMissing ? 'You can approve once your agent attaches the filled-in form.' : 'You can approve once the parts marked in red are gone. Remove them yourself, or send the draft back.'}
            </p>
          ) : null}
        </div>
      ) : null}

      {closed ? null : (
        <p role="status" className={`min-h-4 text-xs ${said && !said.ok ? 'text-red' : 'text-muted'}`}>
          {said?.message}
        </p>
      )}
    </section>
  );
}
