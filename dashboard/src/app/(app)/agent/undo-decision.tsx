'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { useJobActions } from '@/hooks/use-job-actions';
import { withDone } from '@/lib/done-notice';
import type { JobStatus } from '@/schemas/gateway.schema';

/**
 * Puts a decided job back to New, only if it still has the decision this row shows (`status`, made at
 * `changedAt`). On
 * success the row leaves the list and the page's status line says so. A decision that changed meanwhile
 * is said in that status line too, since the refresh can take the row (and anything beside it) away;
 * any other failure keeps the row, so it stays beside the button in words.
 */
export function UndoDecision({ jobId, jobTitle, status, changedAt }: { jobId: string; jobTitle: string; status: JobStatus; changedAt: string | null }) {
  const router = useRouter();
  const { undoDecision } = useJobActions();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <Button
        type="button"
        variant="text"
        size="text"
        className="min-h-6"
        disabled={pending}
        aria-busy={pending}
        aria-label={`Undo the decision on ${jobTitle}`}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await undoDecision(jobId, status, changedAt);
            if (result.ok) router.replace(withDone('alreadyNew' in result ? 'already-new' : 'undone'), { scroll: false });
            else if ('changed' in result) router.replace(withDone('not-undone'), { scroll: false });
            else setError(result.message);
          });
        }}
      >
        {pending ? 'Undoing…' : 'Undo'}
      </Button>
      <span role="status" className="text-xs text-red empty:hidden">
        {error}
      </span>
    </span>
  );
}
