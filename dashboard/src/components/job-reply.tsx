'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useId, useState, useTransition } from 'react';
import { ReplyFrom, ReplyText } from '@/components/reply-email';
import { Button } from '@/components/ui/button';
import { useReplyActions } from '@/hooks/use-replies';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { OUTCOME_LABELS } from '@/lib/job-outcomes';
import { gatewayKeys } from '@/lib/query-keys';
import { jobOutcomeSchema, type Reply } from '@/schemas/gateway.schema';

/** An email about this application that nobody has answered yet, in the place of "Have you heard back": the owner says what it means. */
export function JobReply({ reply, jobId }: { reply: Reply; jobId: string }) {
  const { answer, setJob } = useReplyActions();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  const id = useId();
  const { data: health } = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => browserGateway.health().catch(() => null) });
  const noAgent = health ? health.agents.listening === 0 && !health.agents.working : false;

  const send = (action: () => Promise<ActionResult>) => {
    startTransition(async () => {
      const result = await action();
      setFailed(result.ok ? null : result.message);
    });
  };

  return (
    <section aria-labelledby={`${id}-from`} className="has-settled flex flex-col gap-5 border-t border-line-soft pt-4">
      <div className="flex flex-col gap-2.5">
        <div>
          <h4 id={`${id}-from`} className="text-[0.8125rem] font-bold">They sent you an email</h4>
          <ReplyFrom reply={reply} />
        </div>
        <ReplyText reply={reply} withSubject />
      </div>
      <div className="flex flex-col gap-2.5">
        <h4 id={`${id}-ask`} className="text-[0.8125rem] font-bold">What does this email say?</h4>
        <div role="group" aria-labelledby={`${id}-ask`} aria-busy={pending} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {jobOutcomeSchema.options.map((outcome) => (
            <Button key={outcome} type="button" className="max-sm:min-h-11" disabled={pending} onClick={() => { send(() => answer(reply.id, outcome, jobId)); }}>
              {OUTCOME_LABELS[outcome]}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-5">
          <Button type="button" variant="text" size="text" className="min-h-8" disabled={pending} onClick={() => { send(() => answer(reply.id, 'receipt', jobId)); }}>
            They only got my application
          </Button>
          <Button type="button" variant="text" size="text" className="min-h-8" disabled={pending} onClick={() => { send(() => setJob(reply.id, null)); }}>
            This isn&apos;t about this job
          </Button>
        </div>
        <p role="status" className="text-xs text-red empty:hidden">{failed}</p>
        {noAgent ? (
          <p className="text-xs text-muted">
            An AI agent can read these emails and update your jobs for you, faster and with fewer mistakes.{' '}
            <Link href="/gateway#agent" className="font-medium text-ink underline">Connect an AI agent</Link>
          </p>
        ) : null}
      </div>
    </section>
  );
}
