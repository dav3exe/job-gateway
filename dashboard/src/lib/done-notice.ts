import { z } from 'zod';

/**
 * What the owner just did on a page where the item then leaves the list (a draft approved or sent
 * back, a decision undone, or an Undo refused because the decision changed and the refresh moved it). It rides in the URL as `done`, so the page can say so in its status line
 * after the refresh that removes the item, and survives the minute's auto refresh.
 */
export const doneSchema = z.enum(['approved', 'sent-back', 'undone', 'already-new', 'not-undone']);
export type Done = z.infer<typeof doneSchema>;

export const DONE_MESSAGES: Record<Done, string> = {
  approved: 'Approved. Your agent sends it and marks it sent.',
  'sent-back': 'Sent back. Your agent rewrites it and it comes back here.',
  undone: 'Put back to New. It waits in New jobs for your agent again.',
  'already-new': 'It was already back to New, so there was nothing to undo.',
  'not-undone': 'Not undone: the decision changed since this page loaded, so it was left as it is.',
};

/** The current address with `done` set, for router.replace in the browser. */
export function withDone(done: Done): string {
  const url = new URL(window.location.href);
  url.searchParams.set('done', done);
  return `${url.pathname}${url.search}${url.hash}`;
}
