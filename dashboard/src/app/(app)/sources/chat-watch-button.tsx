'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { useSourceActions } from './use-source-actions';

/** Start or stop watching one WhatsApp chat. Watching starts from now; earlier posts are not fetched. */
export function ChatWatchButton({ id, name, watched }: { id: string; name: string; watched: boolean }) {
  const { setChatWatched } = useSourceActions();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Button
        type="button"
        variant={watched ? 'ghost' : 'default'}
        className={watched ? 'text-muted hover:text-ink' : undefined}
        aria-label={watched ? `Stop watching ${name}` : `Watch ${name} for jobs`}
        disabled={pending}
        aria-busy={pending}
        onClick={() => {
          startTransition(async () => {
            setResult(await setChatWatched(id, !watched));
          });
        }}
      >
        {watched ? 'Stop watching' : 'Watch'}
      </Button>
      {pending || result ? (
        <p role="status" className={`text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
          {pending ? 'Saving…' : result?.message}
        </p>
      ) : null}
    </div>
  );
}
