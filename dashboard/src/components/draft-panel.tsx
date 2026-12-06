'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { approveDraft, sendDraftBack } from '@/app/(app)/actions';
import { FormField } from '@/components/form-field';
import { formatFull } from '@/lib/format';
import { draftBackSchema, draftEditSchema, type DraftBackInput, type DraftEditInput } from '@/schemas/draft.schema';
import type { Draft } from '@/schemas/gateway.schema';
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
}

/**
 * The message your agent wrote for this job, and your decision on it. Approve sends exactly this
 * version to the agent; Edit lets you change it first; Send back asks the agent to rewrite it.
 * The parent keys this by job only, so when the agent saves a new version the panel stays mounted:
 * the edit form takes the new text and closes, and a message saying why (for example a refused
 * approval of the old version) stays on screen.
 */
export function DraftPanel({ jobId, draft }: DraftPanelProps) {
  const [mode, setMode] = useState<Mode>('read');
  const [result, setResult] = useState<Result>(null);
  const [pending, startTransition] = useTransition();
  const [seenVersion, setSeenVersion] = useState(draft.version);
  const waiting = draft.status === 'pending' || draft.status === 'changes_requested';
  const idBase = `draft-${jobId}`;

  // A new version arrived: leave edit or send-back mode, so nothing typed for the old one goes out with it.
  if (draft.version !== seenVersion) {
    setSeenVersion(draft.version);
    setMode('read');
  }

  const edit = useForm<DraftEditInput>({
    resolver: zodResolver(draftEditSchema),
    // values (not defaultValues) so the form follows the current draft when a new version arrives.
    values: { subject: draft.subject ?? '', text: draft.text ?? '' },
  });
  const back = useForm<DraftBackInput>({ resolver: zodResolver(draftBackSchema), defaultValues: { note: '' } });

  const run = (action: () => Promise<{ ok: boolean; message: string }>) => {
    setResult(null);
    startTransition(async () => {
      const outcome = await action();
      setResult(outcome);
      if (outcome.ok) setMode('read');
    });
  };

  const onApproveEdited = edit.handleSubmit((values) => {
    run(() => approveDraft(jobId, draft.version, values));
  });
  const onSendBack = back.handleSubmit((values) => {
    run(() => sendDraftBack(jobId, draft.version, values));
  });

  const showSubject = draft.channel === 'email' || Boolean(draft.subject);

  return (
    <section aria-labelledby={`${idBase}-title`} className="flex flex-col gap-2 border border-line p-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h4 id={`${idBase}-title`} className="text-[0.8125rem] font-bold">
          Message from your agent
        </h4>
        <span className="text-xs text-muted">
          {draft.status === 'pending'
            ? 'Waiting for you'
            : draft.status === 'changes_requested'
              ? 'Sent back, waiting for a new version'
              : draft.status === 'approved'
                ? `Approved ${draft.approvedAt ? formatFull(draft.approvedAt) : ''}, waiting for your agent to send it`
                : `Sent ${draft.sentAt ? formatFull(draft.sentAt) : ''}`}
        </span>
      </div>

      <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-0.5 text-[0.8125rem]">
        <dt className="text-muted">Via</dt>
        <dd>{draft.channel ? (CHANNELS[draft.channel] ?? draft.channel) : 'Not said'}</dd>
        <dt className="text-muted">To</dt>
        <dd className="break-all">{draft.to ?? 'Not said'}</dd>
        {showSubject && mode !== 'edit' ? (
          <>
            <dt className="text-muted">Subject</dt>
            <dd>{draft.subject ?? 'None'}</dd>
          </>
        ) : null}
      </dl>

      {draft.status === 'changes_requested' && draft.note ? (
        <p className="bg-paper p-2 text-[0.8125rem]">
          <span className="font-bold">You asked: </span>
          {draft.note}
        </p>
      ) : null}

      {mode === 'edit' ? (
        <form onSubmit={(event) => void onApproveEdited(event)} noValidate className="flex flex-col gap-2">
          {showSubject ? (
            <FormField id={`${idBase}-subject`} label="Subject" error={edit.formState.errors.subject?.message}>
              {(control) => <Input {...control} type="text" {...edit.register('subject')} />}
            </FormField>
          ) : null}
          <FormField id={`${idBase}-text`} label="Message" hint="Your version is what the agent sends, word for word." error={edit.formState.errors.text?.message}>
            {(control) => <Textarea {...control} rows={8} className="resize-y" {...edit.register('text')} />}
          </FormField>
          <div className="flex flex-wrap gap-1.5">
            <Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>
              {pending ? 'Approving…' : 'Approve my version'}
            </Button>
            <Button type="button" disabled={pending} onClick={() => { setMode('read'); }}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <p className="max-h-60 overflow-y-auto overscroll-contain bg-paper p-2 text-[0.8125rem] leading-relaxed whitespace-pre-line">{draft.text}</p>
      )}

      {mode === 'back' ? (
        <form onSubmit={(event) => void onSendBack(event)} noValidate className="flex flex-col gap-2">
          <FormField id={`${idBase}-note`} label="What should the agent change?" error={back.formState.errors.note?.message}>
            {(control) => <Textarea {...control} rows={3} className="resize-y" {...back.register('note')} />}
          </FormField>
          <div className="flex flex-wrap gap-1.5">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? 'Sending back…' : 'Send back'}
            </Button>
            <Button type="button" disabled={pending} onClick={() => { setMode('read'); }}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {waiting && mode === 'read' ? (
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            variant="primary"
            disabled={pending}
            aria-busy={pending}
            onClick={() => {
              run(() => approveDraft(jobId, draft.version));
            }}
          >
            {pending ? 'Approving…' : 'Approve'}
          </Button>
          <Button type="button" disabled={pending} onClick={() => { setResult(null); setMode('edit'); }}>
            Edit
          </Button>
          {draft.status === 'pending' ? (
            <Button type="button" disabled={pending} onClick={() => { setResult(null); setMode('back'); }}>
              Send back
            </Button>
          ) : null}
        </div>
      ) : null}

      <p role="status" className={`min-h-4 text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
        {result?.message}
      </p>
    </section>
  );
}
