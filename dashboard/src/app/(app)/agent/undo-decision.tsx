'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { setJobStatus } from '@/app/(app)/actions';
import { Button } from '@/components/ui/button';
import { withDone } from '@/lib/done-notice';

/**
 * Puts a decided job back to New. On success the row leaves the list and the page's status line says
 * so; a failure stays beside the button in words.
 */
export function UndoDecision({ jobId, jobTitle }: { jobId: string; jobTitle: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <Button
        type="button"
        size="sm"
        disabled={pending}
        aria-busy={pending}
        aria-label={`Undo the decision on ${jobTitle}`}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await setJobStatus(jobId, 'new');
            if (result.ok) router.replace(withDone('undone'), { scroll: false });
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
