'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { removeJobSite, setJobSiteEnabled } from './actions';

/** On/off for the agent, and remove with a second click to confirm. Jobs found there are kept. */
export function JobSiteControls({ id, name, enabled }: { id: string; name: string; enabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const run = (action: () => Promise<{ ok: boolean; message: string }>) => {
    startTransition(async () => {
      setResult(await action());
      setConfirming(false);
    });
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap gap-1.5" aria-busy={pending}>
        <Button
          type="button"
          variant={enabled ? 'primary' : 'default'}
          aria-label={enabled ? `Stop watching ${name}` : `Watch ${name}`}
          disabled={pending}
          onClick={() => {
            run(() => setJobSiteEnabled(id, !enabled));
          }}
        >
          {enabled ? 'Stop watching' : 'Watch'}
        </Button>
        {confirming ? (
          <>
            <Button
              type="button"
              
              disabled={pending}
              onClick={() => {
                run(() => removeJobSite(id));
              }}
            >
              Remove {name}
            </Button>
            <Button
              type="button"
              
              disabled={pending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              Keep
            </Button>
          </>
        ) : (
          <Button
            type="button"
            
            aria-label={`Remove ${name}`}
            disabled={pending}
            onClick={() => {
              setConfirming(true);
              setResult(null);
            }}
          >
            Remove
          </Button>
        )}
      </div>
      <p role="status" className={`min-h-4 text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
        {pending ? 'Saving…' : result?.message}
      </p>
    </div>
  );
}
