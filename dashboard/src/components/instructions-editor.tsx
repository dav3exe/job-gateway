'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { instructionsFormSchema, type InstructionsFormInput } from '@/schemas/instructions.schema';

type SaveResult = { ok: boolean; message: string };

interface InstructionsEditorProps {
  /** Unique per editor on the page; used for the field's id. */
  id: string;
  /** What the instructions are about, for button names ("C4", "Telegram"). */
  subject: string;
  instructions: string | null;
  /** A server action bound to the chat, site or platform. */
  save: (input: InstructionsFormInput) => Promise<SaveResult>;
  hint?: string;
}

/**
 * Your instructions for the agent about one chat, site or platform: shown as text, edited in place.
 * Only the dashboard (owner key) can save them; the agent reads them and cannot change them.
 */
export function InstructionsEditor({ id, subject, instructions, save, hint }: InstructionsEditorProps) {
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<SaveResult | null>(null);
  const [pending, startTransition] = useTransition();
  const toggleId = `${id}-toggle`;
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    formState: { errors },
  } = useForm<InstructionsFormInput>({ resolver: zodResolver(instructionsFormSchema), defaultValues: { instructions: instructions ?? '' } });

  // Opening the form moves focus into it; the values were reset to the saved text when it opened.
  useEffect(() => {
    if (editing) setFocus('instructions');
  }, [editing, setFocus]);

  const open = () => {
    reset({ instructions: instructions ?? '' });
    setStatus(null);
    setEditing(true);
  };

  const close = () => {
    setEditing(false);
    // Wait for the toggle button to render again before returning focus to it.
    requestAnimationFrame(() => document.getElementById(toggleId)?.focus());
  };

  const onSubmit = handleSubmit((values) => {
    setStatus(null);
    startTransition(async () => {
      const result = await save(values);
      setStatus(result);
      if (result.ok) close();
    });
  });

  if (!editing) {
    return (
      <div className="flex flex-col items-start gap-1">
        {instructions ? (
          <div className="w-full bg-paper p-2">
            <p className="text-[0.6875rem] font-bold text-muted">Instructions for the agent</p>
            <p className="mt-0.5 text-[0.8125rem] whitespace-pre-line text-ink">{instructions}</p>
          </div>
        ) : null}
        <button id={toggleId} type="button" className="btn" aria-label={`${instructions ? 'Edit' : 'Add'} instructions for the agent about ${subject}`} onClick={open}>
          {instructions ? 'Edit instructions' : 'Add instructions'}
        </button>
        {status ? (
          <p role="status" className={`text-xs ${status.ok ? 'text-muted' : 'text-red'}`}>
            {status.message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void onSubmit(event)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !pending) close();
      }}
      noValidate
      className="flex w-full flex-col gap-2"
    >
      <FormField
        id={id}
        label={`Instructions for the agent about ${subject}`}
        hint={hint ?? 'In your own words. The agent reads them before it works on this, and cannot change them. Leave empty to remove them.'}
        error={errors.instructions?.message}
      >
        {(control) => <textarea {...control} rows={3} className="field resize-y text-ink" {...register('instructions')} />}
      </FormField>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="submit" className="btn" disabled={pending} aria-busy={pending}>
          {pending ? 'Saving…' : 'Save instructions'}
        </button>
        <button type="button" className="btn" disabled={pending} onClick={close}>
          Cancel
        </button>
        <p role="status" className={`text-xs ${status && !status.ok ? 'text-red' : 'text-muted'}`}>
          {status && !status.ok ? status.message : null}
        </p>
      </div>
    </form>
  );
}
