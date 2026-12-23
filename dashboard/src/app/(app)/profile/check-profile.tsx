'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { useProfileActions } from '@/hooks/use-profile-actions';
import type { ActionResult } from '@/lib/action-result';

/** Asked once, after an agent filled in the profile from what it knew. The owner can also tell the agent instead. */
export function CheckProfile({ needsCheck }: { needsCheck: boolean }) {
  const { confirm } = useProfileActions();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  if (!needsCheck) {
    return result?.ok ? (
      <p role="status" className="module px-4 py-3 text-sm font-bold">{result.message}</p>
    ) : null;
  }
  return (
    <section aria-label="Check your profile" className="module flex flex-wrap items-center gap-x-6 gap-y-2.5 border-ink px-4 py-3.5">
      <div className="min-w-0 flex-1 basis-80">
        <h2 className="text-[0.9375rem] font-bold">Your agent filled in your profile. Is it all correct?</h2>
        <p className="mt-0.5 text-[0.8125rem] text-muted">It left out what it didn&apos;t know. Change anything that&apos;s wrong here, or tell your agent. You can also tell your agent it&apos;s correct.</p>
        {result && !result.ok ? <p role="alert" className="mt-1 text-[0.8125rem] text-red-deep">{result.message}</p> : null}
      </div>
      <Button
        type="button"
        variant="primary"
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            setResult(await confirm());
          });
        }}
      >
        {pending ? 'Saving…' : "Yes, it's correct"}
      </Button>
    </section>
  );
}
