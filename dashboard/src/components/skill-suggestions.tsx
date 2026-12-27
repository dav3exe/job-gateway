'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { RetryButton } from '@/components/retry-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { mySuggestions, suggestSkill } from '@/lib/hosted-client';
import { accountKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { SUGGESTIONS_WAITING, suggestionSchema, tooManyWaiting, type MySuggestion, type SuggestionInput } from '@/schemas/skill-suggestion.schema';

/** Answers come days apart, and every read wakes the free database. */
const STALE_MS = 10 * 60_000;
const EMPTY: SuggestionInput = { name: '', sourceUrl: '', reason: '' };
/** The newest few show; the rest open on request, so a long history does not push the form far down. */
const SHOWN = 3;

/** Where a suggestion stands, as a sentence: no status labels on this page (Chloe, 18 Dec 2026). */
function standing({ name, status, note, skillName }: MySuggestion): string {
  if (status === 'new') return 'Our team will read it and answer here.';
  if (status === 'accepted') return 'Our team liked it and is checking it line by line.';
  if (status === 'added') {
    if (!skillName) return 'Our team added it.';
    return skillName === name ? 'It is in the skills above.' : `It is in the skills above, as ${skillName}.`;
  }
  return `Our team will not add this one. ${note ?? ''}`.trim();
}

/** Under the skills (S3): suggest a skill, and what became of the ones this person suggested. */
export function SkillSuggestions() {
  const client = useQueryClient();
  const suggestions = useQuery({ queryKey: accountKeys.skillSuggestions(), queryFn: mySuggestions, staleTime: STALE_MS });
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const items = suggestions.data ?? [];
  const full = items.filter((item) => item.status === 'new').length >= SUGGESTIONS_WAITING;
  return (
    <Module title="Missing a skill?">
      {items.length > 0 ? (
        <section aria-labelledby="my-suggestions">
          <h3 id="my-suggestions" className="bg-paper px-5 py-2 text-xs font-bold text-muted">
            You suggested
          </h3>
          <ul>
            {(all ? items : items.slice(0, SHOWN)).map((item) => (
              <li key={item.id} className="border-t border-line-soft px-5 py-3 text-[0.8125rem]">
                <p className="font-bold break-words">{item.name}</p>
                <p className="max-w-[70ch] text-pretty break-words whitespace-pre-line text-muted">{standing(item)}</p>
              </li>
            ))}
          </ul>
          {items.length > SHOWN ? (
            <div className="border-t border-line-soft px-5 py-1.5">
              <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show all ${String(items.length)}`}
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
      {suggestions.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-soft px-5 py-3 text-[0.8125rem] text-muted">
          <p>Your suggestions could not be loaded.</p>
          <RetryButton onRetry={() => suggestions.refetch()} />
        </div>
      ) : null}
      <div className={cn('px-5 py-4 text-[0.8125rem]', (items.length > 0 || suggestions.isError) && 'border-t border-line-soft')}>
        {open ? (
          <SuggestForm
            onCancel={() => setOpen(false)}
            onSent={(saved) => {
              client.setQueryData<MySuggestion[]>(accountKeys.skillSuggestions(), (old) => [saved, ...(old ?? [])]);
              // Also right when the list had not loaded before.
              void client.invalidateQueries({ queryKey: accountKeys.skillSuggestions() });
              setSent(saved.name);
              setOpen(false);
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p role="status" className="min-w-0 text-pretty break-words">
              {full ? tooManyWaiting : sent ? `Thank you. ${sent} is with our team now.` : 'Send us a link to a skill you would like. We check it before anyone can add it.'}
            </p>
            {full ? null : (
              <Button type="button" onClick={() => setOpen(true)}>
                {sent ? 'Suggest another' : 'Suggest a skill'}
              </Button>
            )}
          </div>
        )}
      </div>
    </Module>
  );
}

function SuggestForm({ onSent, onCancel }: { onSent: (saved: MySuggestion) => void; onCancel: () => void }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SuggestionInput>({ resolver: zodResolver(suggestionSchema), defaultValues: EMPTY });
  const send = useMutation({ mutationFn: suggestSkill, onSuccess: onSent });
  return (
    <form noValidate aria-labelledby="suggest-title" onSubmit={(event) => void handleSubmit((values) => send.mutate(values))(event)} className="flex max-w-xl flex-col gap-4 py-1">
      <div>
        <h3 id="suggest-title" className="text-sm font-bold">
          Suggest a skill
        </h3>
        <p className="text-pretty text-muted">Our team reads it first. Nothing is added to your agent.</p>
      </div>
      <FormField id="suggest-name" label="Name" error={errors.name?.message}>
        {(props) => <Input {...props} autoFocus autoComplete="off" {...register('name')} />}
      </FormField>
      <FormField id="suggest-url" label="Link to the skill" hint="The page where it is published." error={errors.sourceUrl?.message}>
        {(props) => <Input {...props} type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://" {...register('sourceUrl')} />}
      </FormField>
      <FormField id="suggest-reason" label="What should it help with, and why?" error={errors.reason?.message}>
        {(props) => <Textarea {...props} rows={3} className="resize-y" {...register('reason')} />}
      </FormField>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={send.isPending} aria-busy={send.isPending}>
          {send.isPending ? 'Sending…' : 'Send to our team'}
        </Button>
        <Button type="button" variant="ghost" disabled={send.isPending} onClick={onCancel}>
          Cancel
        </Button>
        <p role="alert" className="w-full text-pretty text-red empty:hidden">
          {send.error?.message}
        </p>
      </div>
    </form>
  );
}
