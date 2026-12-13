'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Loads a block's data again in place, for a block whose gateway call failed. */
export function RetryButton({ onRetry, label = 'Try again' }: { onRetry: () => Promise<unknown>; label?: string }) {
  const [pending, setPending] = useState(false);

  return (
    <Button
      type="button"
      size="sm"
      disabled={pending}
      aria-busy={pending}
      onClick={() => {
        setPending(true);
        void onRetry().finally(() => setPending(false));
      }}
    >
      {pending ? 'Trying again…' : label}
    </Button>
  );
}
