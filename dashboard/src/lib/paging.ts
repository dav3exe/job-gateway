import { z } from 'zod';

/**
 * Page-by-page lists over the gateway's cursor API. `cursor` is where this page starts (absent on
 * page 1); `trail` holds the start of every earlier page, so "Newer" can go back. Cursors are
 * base64url, which never contains "~" or "*", so "~" separates them and "*n" can stand for n pages.
 */
const TRAIL_MAX = 6000;

export const pagingParamsSchema = {
  cursor: z.string().max(300).optional().catch(undefined),
  trail: z.string().max(TRAIL_MAX).optional().catch(undefined),
};

/** "*n" at the front of a trail: the first n pages, whose starts were dropped to keep the address short. */
function foldedPages(entry: string | undefined): number | null {
  const match = entry === undefined ? null : /^\*(\d{1,7})$/.exec(entry);
  return match ? Number(match[1]) : null;
}

/** This page's number, counting the pages folded into "*n". */
export function pageNumber(paging: Paging): number {
  const folded = foldedPages(paging.trail[0]);
  return paging.trail.length + 1 + (folded === null ? 0 : folded - 1);
}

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

/**
 * The page after this one, given the cursor the gateway returned. Deep in a long list the trail would
 * outgrow what the address may hold (and an over-long trail is read as none, losing the way back), so
 * the oldest starts fold into one "*n" entry: Newer still steps back page by page to there, then
 * goes to the first page.
 */
export function olderPage(paging: Paging, nextCursor: string): Paging {
  const trail = [...paging.trail, paging.cursor ?? ''];
  while (trail.join('~').length > TRAIL_MAX && trail.length > 2) {
    const [first, second, ...rest] = trail;
    trail.splice(0, trail.length, `*${String((foldedPages(first) ?? 1) + (foldedPages(second) ?? 1))}`, ...rest);
  }
  return { cursor: nextCursor, trail };
}

/** The page before this one (the first page when its start was folded away), or null on page 1. */
export function newerPage(paging: Paging): Paging | null {
  if (paging.trail.length === 0) return null;
  const previous = paging.trail.at(-1);
  if (foldedPages(previous) !== null) return { trail: [] };
  return { cursor: previous || undefined, trail: paging.trail.slice(0, -1) };
}
