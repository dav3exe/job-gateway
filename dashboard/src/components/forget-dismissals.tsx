'use client';

import { useEffect } from 'react';
import { forgetNeedsYou } from '@/app/(app)/actions';

/**
 * Sends the Needs you dismissals that no longer apply to be forgotten, once, after the page shows (a
 * server component cannot write cookies while it renders). Renders nothing.
 */
export function ForgetDismissals({ keys }: { keys: string[] }) {
  const joined = keys.join(' ');
  useEffect(() => {
    if (joined) void forgetNeedsYou(joined.split(' '));
  }, [joined]);
  return null;
}
