'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useDataSource } from '@/components/data-source';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { gatewayKeys } from '@/lib/query-keys';
import type { Reply, ReplyResult } from '@/schemas/gateway.schema';

const NONE: Reply[] = [];

/** Emails nobody has answered yet: those matched to a job, and those the owner has to match. Only the paired gateway has them. */
export function useReplies(): { matched: Reply[]; unmatched: Reply[] } {
  const source = useDataSource();
  // A gateway from before replies has no such route: nothing waits then.
  const { data } = useQuery({ queryKey: gatewayKeys.replies(), queryFn: () => browserGateway.replies().catch(() => null), enabled: source === 'gateway' });
  const items = data?.items ?? NONE;
  return useMemo(() => ({ matched: items.filter((reply) => !reply.unmatched && reply.jobs.length > 0), unmatched: items.filter((reply) => reply.unmatched) }), [items]);
}

/** What the owner says about an email. Every job query is read again after each. */
export function useReplyActions() {
  const client = useQueryClient();
  return useMemo(() => {
    const run = async (send: () => Promise<unknown>): Promise<ActionResult> => {
      try {
        await send();
        return { ok: true, message: 'Saved.' };
      } catch (error) {
        return { ok: false, message: error instanceof GatewayError ? error.message : 'Could not save your answer. Try again.' };
      } finally {
        await client.invalidateQueries({ queryKey: gatewayKeys.jobs() });
      }
    };
    return {
      answer: (id: string, result: ReplyResult, jobId?: string) => run(() => browserGateway.answerReply(id, { result, ...(jobId ? { jobId } : {}) })),
      setJob: (id: string, jobId: string | null) => run(() => browserGateway.setReplyJob(id, jobId)),
    };
  }, [client]);
}
