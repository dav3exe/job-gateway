'use client';

import { useState, useTransition } from 'react';
import { setChatWatched } from './actions';

/** Start or stop watching one WhatsApp chat. Watching starts from now; earlier posts are not fetched. */
export function ChatWatchButton({ id, name, watched }: { id: string; name: string; watched: boolean }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={`btn ${watched ? 'btn-primary' : ''}`}
        aria-label={watched ? `Stop watching ${name}` : `Watch ${name} for jobs`}
        disabled={pending}
        aria-busy={pending}
        onClick={() => {
          startTransition(async () => {
            setResult(await setChatWatched(id, !watched));
          });
        }}
      >
        {watched ? 'Stop watching' : 'Watch for jobs'}
      </button>
      {pending || result ? (
        <p role="status" className={`text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
          {pending ? 'Saving…' : result?.message}
        </p>
      ) : null}
    </div>
  );
}
