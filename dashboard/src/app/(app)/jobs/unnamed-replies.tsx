'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useId, useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { ReplyFrom, ReplyText } from '@/components/reply-email';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useReplyActions } from '@/hooks/use-replies';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { shortDay } from '@/lib/job-history';
import { gatewayKeys } from '@/lib/query-keys';
import type { ExpectedReply, Reply } from '@/schemas/gateway.schema';

/** Jobs offered before "Show my other jobs". */
const CLOSEST = 3;

/** The first row of the Applied list while emails wait for the owner to say which job they are about. */
export function UnnamedRepliesRow({ count, href, selected }: { count: number; href: string; selected: boolean }) {
  return (
    <Link href={href} scroll={false} aria-current={selected ? 'true' : undefined} className="row-link grid-cols-[minmax(0,1fr)_auto] items-center border-t-[3px] border-t-red">
      <span className="min-w-0">
        <span className="block text-[0.8125rem] font-bold">{count === 1 ? "1 email doesn't name the company" : `${String(count)} emails don't name the company`}</span>
        <span className="mt-0.5 block text-xs text-muted">{count === 1 ? 'Choose which job it is about' : 'Choose which job each one is about'}</span>
      </span>
      <ChevronRight aria-hidden className="row-chevron size-4" strokeWidth={1.75} />
    </Link>
  );
}

/** Those emails, one at a time. */
export function UnnamedReplies({ replies }: { replies: Reply[] }) {
  const reply = replies[0];
  return (
    <Module title="Emails that don't name the company" aside={replies.length > 1 ? <span className="whitespace-nowrap">{replies.length} to go</span> : null} className="lg:flex-1">
      {reply ? <ChooseJob key={reply.id} reply={reply} /> : <p className="px-5 py-4 text-[0.8125rem] text-muted">All done. Every email is with its job.</p>}
    </Module>
  );
}

function ChooseJob({ reply }: { reply: Reply }) {
  const { answer, setJob } = useReplyActions();
  const { data } = useQuery({ queryKey: gatewayKeys.expectedReplies(), queryFn: () => browserGateway.expectedReplies().catch(() => null) });
  const [chosen, setChosen] = useState('');
  const [all, setAll] = useState(false);
  const [find, setFind] = useState('');
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  const id = useId();

  const applications = data?.items ?? [];
  const likely = new Map(reply.jobs.map((job, at) => [job.jobId, at]));
  const ranked = [...applications].sort((a, b) => (likely.get(a.jobId) ?? Infinity) - (likely.get(b.jobId) ?? Infinity) || b.appliedAt.localeCompare(a.appliedAt));
  const closest = ranked.slice(0, CLOSEST);
  const others = ranked.slice(CLOSEST);
  const found = others.filter((job) => nameOf(job).toLowerCase().includes(find.trim().toLowerCase()));

  const send = (action: () => Promise<ActionResult>) => {
    startTransition(async () => {
      const result = await action();
      setFailed(result.ok ? null : result.message);
    });
  };

  return (
    <div className="has-settled flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-2.5">
        <div>
          <h3 className="text-[1.25rem] leading-tight font-bold tracking-[-0.01em] [overflow-wrap:anywhere]">{reply.subject || 'No subject'}</h3>
          <ReplyFrom reply={reply} />
        </div>
        <ReplyText reply={reply} />
      </div>
      <div className="flex flex-col gap-3">
        <h4 id={`${id}-ask`} className="text-[0.8125rem] font-bold">Which job is this email about?</h4>
        <RadioGroup aria-labelledby={`${id}-ask`} value={chosen} onValueChange={setChosen} className="flex flex-col gap-3">
          {closest.map((job) => <JobChoice key={job.jobId} id={`${id}-${job.jobId}`} job={job} />)}
          {all ? (
            <div className="has-settled flex flex-col gap-3">
              <div className="max-w-80">
                <Label htmlFor={`${id}-find`} className="mb-1 block">Find a job or company</Label>
                <Input id={`${id}-find`} type="search" value={find} onChange={(event) => { setFind(event.target.value); }} />
              </div>
              <div className="scroll-panel flex max-h-64 flex-col gap-3 overflow-y-auto border-y border-line-soft py-3">
                {found.map((job) => <JobChoice key={job.jobId} id={`${id}-${job.jobId}`} job={job} />)}
                {found.length === 0 ? <p className="text-[0.8125rem] text-muted">No job matches that.</p> : null}
              </div>
            </div>
          ) : null}
        </RadioGroup>
        <div className="flex flex-wrap gap-x-5">
          {!all && others.length > 0 ? (
            <Button type="button" variant="text" size="text" className="min-h-8" onClick={() => { setAll(true); }}>
              Show my {others.length} other {others.length === 1 ? 'job' : 'jobs'}
            </Button>
          ) : null}
          <Button type="button" variant="text" size="text" className="min-h-8" disabled={pending} onClick={() => { send(() => answer(reply.id, 'not_related')); }}>
            None of these
          </Button>
        </div>
      </div>
      <div className="flex flex-col items-start gap-2.5">
        <Button type="button" variant="primary" disabled={pending} aria-busy={pending} onClick={() => { if (chosen) send(() => setJob(reply.id, chosen)); else setFailed('Choose a job first.'); }}>
          Add to this job
        </Button>
        <p role="status" className="text-xs text-red empty:hidden">{failed}</p>
        <p className="text-xs text-muted">{reply.remembers && reply.fromName ? `The email moves to that job, and the next one from ${reply.fromName} goes there by itself.` : 'The email moves to that job.'}</p>
      </div>
    </div>
  );
}

const nameOf = (job: ExpectedReply): string => [job.title, job.company].filter(Boolean).join(', ') || 'A job with no name';

function JobChoice({ id, job }: { id: string; job: ExpectedReply }) {
  return (
    <div className="flex items-start gap-2.5">
      <RadioGroupItem id={id} value={job.jobId} className="mt-0.5 size-5 [&_span]:size-2.5" />
      <label htmlFor={id} className="min-w-0 cursor-pointer text-[0.8125rem] [overflow-wrap:anywhere]">
        {nameOf(job)}
        <span className="num block text-xs text-muted">You applied on {shortDay(job.appliedAt)}</span>
      </label>
    </div>
  );
}
