import Link from 'next/link';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { dismissNeedsYou } from '@/app/(app)/actions';
import { Button } from '@/components/ui/button';

export interface NeedsYouItem {
  /**
   * Stable for the same thing and new when the thing changes, so dismissing hides only this one:
   * for example "draft:<job id>:<version>" brings the bar back when the agent rewrites the draft.
   */
  key: string;
  message: ReactNode;
  action?: { href: string; label: string };
  /** Words for the dismiss button, for something that comes back: its key then changes with the day. */
  later?: string;
}

/**
 * One thing waiting on the owner, with the action that deals with it and a Dismiss button.
 * Shows the first item not dismissed in this browser (`dismissed`, from its cookie); dismissing it
 * brings up the next, if any.
 */
export function NeedsYouBar({ items, dismissed }: { items: NeedsYouItem[]; dismissed: readonly string[] }) {
  const waiting = items.filter((item) => !dismissed.includes(item.key));
  const item = waiting[0];
  if (!item) return null;
  const more = waiting.length - 1;

  return (
    <section aria-label="Needs you" className="module needs-owner flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5 text-[0.8125rem]">
      <div className="min-w-0 flex-1 basis-72">
        <p className="text-xs font-medium text-red-deep">
          Needs you{more > 0 ? <span className="num text-muted">, and {more} more after this</span> : null}
        </p>
        <p className="mt-0.5 text-pretty">{item.message}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {item.action ? (
          <Button asChild variant="primary">
            <Link href={item.action.href}>{item.action.label}</Link>
          </Button>
        ) : null}
        <form action={dismissNeedsYou.bind(null, item.key)}>
          {item.later ? (
            <Button type="submit">{item.later}</Button>
          ) : (
            <Button type="submit" size="icon" aria-label="Dismiss">
              <X aria-hidden className="size-4" strokeWidth={1.5} />
            </Button>
          )}
        </form>
      </div>
    </section>
  );
}
