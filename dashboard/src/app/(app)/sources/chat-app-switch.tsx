'use client';

import { useEffect, useOptimistic, useState, useTransition } from 'react';
import { Switch } from '@/components/ui/switch';
import type { ChatApp } from '@/schemas/gateway.schema';
import { useSourceActions } from './use-source-actions';

/**
 * The switch for reading one chat app. It moves at once, then follows the gateway: if the gateway refuses
 * (it cannot connect again, say) it moves back and the reason shows under it.
 */
export function ChatAppSwitch({ app, name, on }: { app: ChatApp; name: string; on: boolean }) {
  const { setChatAppOn } = useSourceActions();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(on);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  // A success note has done its job once read; an error stays until the next try.
  useEffect(() => {
    if (!result?.ok) return;
    const timer = setTimeout(() => {
      setResult(null);
    }, 8000);
    return () => {
      clearTimeout(timer);
    };
  }, [result]);

  // A fragment: the row wraps, so the message takes its own full-width line under the app's name and switch.
  // The live region stays in the page while empty (no display: none), so screen readers announce what fills it.
  return (
    <>
      <Switch
        checked={shown}
        aria-label={`Read ${name}`}
        aria-busy={pending}
        disabled={pending}
        onCheckedChange={(next) => {
          startTransition(async () => {
            setShown(next);
            setResult(await setChatAppOn(app, next));
          });
        }}
      />
      <p role="status" className={`basis-full pb-1.5 text-xs empty:pb-0 ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
        {pending ? (shown ? 'Connecting…' : 'Pausing…') : (result?.message ?? '')}
      </p>
    </>
  );
}
