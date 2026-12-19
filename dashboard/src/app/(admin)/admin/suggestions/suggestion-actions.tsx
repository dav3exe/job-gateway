'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { declineNoteSchema, type SuggestionStatus } from '@/schemas/skill-suggestion.schema';
import { acceptSuggestionAction, declineSuggestionAction, type SuggestionActionResult } from './actions';

/** What an admin can do with one suggestion: accept it (then add its files), or decline it with a reason. */
export function SuggestionActions({ id, name, status, versionId }: { id: string; name: string; status: SuggestionStatus; versionId: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string>();
  const [problem, setProblem] = useState<string | null>(null);
  const toForm = `/admin/skills/new?suggestion=${id}`;

  const run = (action: () => Promise<SuggestionActionResult>) => {
    setProblem(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) setProblem(result.message);
      else if (result.toAdd) router.push(toForm);
    });
  };
  const decline = () => {
    const checked = declineNoteSchema.safeParse(note);
    setNoteError(checked.error?.issues[0]?.message);
    if (checked.success) run(() => declineSuggestionAction(id, checked.data));
  };

  const open = versionId ? (
    <Button asChild>
      <Link href={`/admin/skills/${versionId}`} prefetch={false}>
        Open the skill
      </Link>
    </Button>
  ) : null;
  if (status === 'declined' || (status === 'added' && !open)) return null;
  return (
    <div className="mt-3 flex flex-col gap-3">
      {declining ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            decline();
          }}
          className="flex max-w-xl flex-col gap-3"
        >
          <FormField id={`decline-${id}`} label="Why not?" hint="The person who suggested it reads this." error={noteError}>
            {(props) => <Textarea {...props} autoFocus rows={2} className="resize-y" value={note} onChange={(event) => setNote(event.target.value)} />}
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              Decline it
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setDeclining(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {status === 'new' ? (
            <Button type="button" aria-label={`Accept: ${name}`} disabled={pending} aria-busy={pending} onClick={() => run(() => acceptSuggestionAction(id))}>
              Accept
            </Button>
          ) : (
            (open ?? (
              <Button asChild>
                <Link href={toForm} prefetch={false}>
                  Add its files
                </Link>
              </Button>
            ))
          )}
          {status === 'added' ? null : (
            <Button type="button" variant="ghost" aria-label={`Decline: ${name}`} disabled={pending} onClick={() => setDeclining(true)}>
              Decline…
            </Button>
          )}
        </div>
      )}
      <p role="alert" className="text-pretty text-red empty:hidden">
        {problem}
      </p>
    </div>
  );
}
