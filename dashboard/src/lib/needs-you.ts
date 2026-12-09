import 'server-only';
import { cookies } from 'next/headers';
import { z } from 'zod';

/**
 * Items the owner dismissed from the "Needs you" bar, remembered in this browser only (like the
 * setup checklist's Hide): the gateway needs no new setting. Each item has its own key, so a new
 * item that needs the owner shows the bar again.
 */
export const NEEDS_YOU_COOKIE = 'needs_you_dismissed';

/** Most recent dismissals kept; older ones fall off so the cookie stays small. */
export const NEEDS_YOU_KEEP = 30;

/** Keys are short and cookie-safe, for example "draft:<job id>:<version>". */
export const needsYouKeySchema = z.string().regex(/^[\w:.-]{1,80}$/);

const SEPARATOR = '~';

export function parseDismissed(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(SEPARATOR).filter((key) => needsYouKeySchema.safeParse(key).success);
}

export function serializeDismissed(keys: string[]): string {
  return keys.slice(-NEEDS_YOU_KEEP).join(SEPARATOR);
}

export async function dismissedNeedsYou(): Promise<Set<string>> {
  return new Set(parseDismissed((await cookies()).get(NEEDS_YOU_COOKIE)?.value));
}
