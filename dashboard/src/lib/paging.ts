import { z } from 'zod';

/**
 * Page-by-page lists over the gateway's cursor API. `cursor` is where this page starts (absent on
 * page 1); `trail` holds the start of every earlier page, so "Newer" can go back. Cursors are
 * base64url, which never contains "~", so it separates them.
 */
export const pagingParamsSchema = {
  cursor: z.string().max(300).optional().catch(undefined),
  trail: z.string().max(6000).optional().catch(undefined),
};

export interface Paging {
  cursor?: string | undefined;
  trail: string[];
}

export function readPaging(params: { cursor?: string | undefined; trail?: string | undefined }): Paging {
  // Page 2 has an empty trail ("trail="): page 1 starts with no cursor. It still means a page lies before.
  return { cursor: params.cursor, trail: params.trail !== undefined ? params.trail.split('~') : [] };
}

/** Adds the paging of `paging` to URL params (page 1 adds nothing). */
export function setPaging(params: URLSearchParams, paging: Paging): void {
  if (paging.cursor) params.set('cursor', paging.cursor);
  if (paging.trail.length > 0) params.set('trail', paging.trail.join('~'));
}

/** The page after this one, given the cursor the gateway returned. */
export function olderPage(paging: Paging, nextCursor: string): Paging {
  return { cursor: nextCursor, trail: [...paging.trail, paging.cursor ?? ''] };
}

/** The page before this one, or null on page 1. */
export function newerPage(paging: Paging): Paging | null {
  if (paging.trail.length === 0) return null;
  const previous = paging.trail.at(-1);
  return { cursor: previous || undefined, trail: paging.trail.slice(0, -1) };
}
