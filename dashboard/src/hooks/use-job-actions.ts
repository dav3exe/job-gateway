'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { z } from 'zod';
import { useJobsApi } from '@/components/data-source';
import { statusLabel } from '@/components/status-badge';
import type { ActionResult } from '@/lib/action-result';
import { GatewayError } from '@/lib/gateway-core';
import { gatewayKeys } from '@/lib/query-keys';
import { draftBackSchema, draftEditSchema, type DraftBackInput, type DraftEditInput } from '@/schemas/draft.schema';
import { jobOutcomeSchema, jobStatusSchema, settableStatusSchema, type JobOutcome } from '@/schemas/gateway.schema';


/**
 * An Undo refused because the decision changed since the page loaded (the refresh may move the row),
 * or one with nothing to do because the job was already back to New.
 */
export type UndoResult = ActionResult | { ok: false; message: string; changed: true } | { ok: true; message: string; alreadyNew: true };

const undoSchema = z.object({ jobId: z.string().min(1).max(64), shown: jobStatusSchema, shownAt: z.string().max(40).nullable() });
const setStatusSchema = z.object({ jobId: z.string().min(1).max(64), status: settableStatusSchema });
const outcomeSchema = z.object({ jobId: z.string().min(1).max(64), outcome: jobOutcomeSchema.nullable(), at: z.iso.datetime().optional() });
const draftRefSchema = z.object({ jobId: z.string().min(1).max(64), version: z.number().int().min(1) });

const messageOf = (error: unknown, fallback: string): string => (error instanceof GatewayError ? error.message : fallback);

/** A draft that changed while you were reading it: say so; the refresh shows the new one. */
function draftFailure(error: unknown, fallback: string): ActionResult {
  if (error instanceof GatewayError && error.code === 'CONFLICT') {
    return { ok: false, message: 'The agent changed this draft while you were reading it. The new version is shown now; read it before approving.' };
  }
  return { ok: false, message: messageOf(error, fallback) };
}

/**
 * Decisions and draft approvals, sent from the browser to the gateway, or to our server without one. After each
 * one, every job query is refetched. No server-rendered part of a page reads jobs, so the page is not rendered again
 * on the server (that cost a Vercel function run for every decision).
 */
export function useJobActions() {
  const client = useQueryClient();
  const api = useJobsApi();

  const refresh = useCallback(async () => {
    await client.invalidateQueries({ queryKey: gatewayKeys.jobs() });
  }, [client]);

  return useMemo(
    () => ({
      /** Records your decision on a job, the same field the agent writes. */
      async setJobStatus(jobId: string, status: string): Promise<ActionResult> {
        const parsed = setStatusSchema.safeParse({ jobId, status });
        if (!parsed.success) return { ok: false, message: 'That status cannot be set.' };
        try {
          await api.updateJob(parsed.data.jobId, { status: parsed.data.status });
          return { ok: true, message: `Marked ${parsed.data.status}.` };
        } catch (error) {
          return { ok: false, message: messageOf(error, 'Could not save the change.') };
        } finally {
          await refresh();
        }
      },

      /** Records how an application went, or takes the answer back (null). `at` is when you heard, if not just now. */
      async setJobOutcome(jobId: string, outcome: JobOutcome | null, at?: string): Promise<ActionResult> {
        const parsed = outcomeSchema.safeParse({ jobId, outcome, at });
        if (!parsed.success) return { ok: false, message: 'That answer cannot be saved.' };
        try {
          await api.setJobOutcome(parsed.data.jobId, { outcome: parsed.data.outcome, ...(parsed.data.at ? { at: parsed.data.at } : {}) });
          return { ok: true, message: outcome === null ? 'Answer removed.' : at ? 'Date saved.' : 'Answer saved.' };
        } catch (error) {
          return { ok: false, message: messageOf(error, 'Could not save your answer. Try again.') };
        } finally {
          await refresh();
        }
      },

      /**
       * Agent page Undo: puts a decided job back to New, but only if it still has the very decision the row
       * showed: the same status made at the same time (`shownAt`, its statusChangedAt), so a decision that
       * changed and changed back is not wiped out either. A job already back to New writes nothing and says
       * so. The gateway has no conditional update, so a decision landing between the check and the write
       * can still be overwritten.
       */
      async undoDecision(jobId: string, shown: string, shownAt: string | null): Promise<UndoResult> {
        const parsed = undoSchema.safeParse({ jobId, shown, shownAt });
        if (!parsed.success) return { ok: false, message: 'That decision cannot be undone.' };
        try {
          const job = await api.job(parsed.data.jobId);
          if (job.status === 'new') return { ok: true, alreadyNew: true, message: 'It was already back to New.' };
          if (job.status !== parsed.data.shown || job.statusChangedAt !== parsed.data.shownAt) {
            return { ok: false, changed: true, message: `Not undone: the decision changed to ${statusLabel(job.status)} since this page loaded, so it was left as it is.` };
          }
          await api.updateJob(parsed.data.jobId, { status: 'new' });
          return { ok: true, message: 'Put back to New.' };
        } catch (error) {
          return { ok: false, message: messageOf(error, 'Could not undo the decision.') };
        } finally {
          await refresh();
        }
      },

      /** Approves the version of the draft you read; with edits, your text is what the agent sends. */
      async approveDraft(jobId: string, version: number, edits?: DraftEditInput): Promise<ActionResult> {
        const ref = draftRefSchema.safeParse({ jobId, version });
        if (!ref.success) return { ok: false, message: 'Unknown draft.' };
        const parsedEdits = edits ? draftEditSchema.safeParse(edits) : null;
        if (parsedEdits && !parsedEdits.success) return { ok: false, message: parsedEdits.error.issues[0]?.message ?? 'Check the message.' };
        try {
          const job = await api.approveDraft(ref.data.jobId, {
            version: ref.data.version,
            ...(parsedEdits?.success ? { text: parsedEdits.data.text, subject: parsedEdits.data.subject || null } : {}),
          });
          // The job leaves the waiting list: keeping its new state here stops the Jobs page blanking while it reads it again.
          client.setQueryData(gatewayKeys.job(jobId), job);
          return { ok: true, message: 'Approved. Your agent sends it and marks it sent.' };
        } catch (error) {
          return draftFailure(error, 'Could not approve the draft.');
        } finally {
          await refresh();
        }
      },

      /** Sends a draft back to the agent with what to change. */
      async sendDraftBack(jobId: string, version: number, input: DraftBackInput): Promise<ActionResult> {
        const ref = draftRefSchema.safeParse({ jobId, version });
        const parsed = draftBackSchema.safeParse(input);
        if (!ref.success) return { ok: false, message: 'Unknown draft.' };
        if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Say what to change.' };
        try {
          const job = await api.requestDraftChanges(ref.data.jobId, { version: ref.data.version, note: parsed.data.note });
          client.setQueryData(gatewayKeys.job(jobId), job);
          return { ok: true, message: 'Sent back. Your agent rewrites it and it comes back here.' };
        } catch (error) {
          return draftFailure(error, 'Could not send the draft back.');
        } finally {
          await refresh();
        }
      },
    }),
    [api, client, refresh],
  );
}
