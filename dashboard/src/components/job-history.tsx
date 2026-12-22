'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useJobsApi } from '@/components/data-source';
import { SkelLines } from '@/components/skeleton';
import { Button } from '@/components/ui/button';
import { formatFull } from '@/lib/format';
import { historySteps, shortDay } from '@/lib/job-history';
import { gatewayKeys } from '@/lib/query-keys';
import type { Job } from '@/schemas/gateway.schema';

/** Steps shown before the older ones are folded away, so a job decided many times stays short. */
const SHOWN = 8;

/** A job's steps. enabled: false on a gateway that keeps none. */
export function useJobHistory(jobId: string, enabled: boolean) {
  const api = useJobsApi();
  return useQuery({ queryKey: gatewayKeys.jobHistory(jobId), queryFn: () => api.jobHistory(jobId), enabled });
}

/** What happened to a job, oldest first: the day, the step, and who did it. The latest step is bold. */
export function JobHistory({ job }: { job: Job }) {
  const [all, setAll] = useState(false);
  const history = useJobHistory(job.id, true);

  const steps = historySteps(job, history.data?.items ?? []);
  const hidden = all ? 0 : Math.max(0, steps.length - SHOWN);

  if (history.isPending) return <SkelLines lines={3} className="max-w-xs" />;
  return (
    <>
      {history.isError ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-red">
          The history could not be loaded.
          <Button type="button" variant="text" size="text" onClick={() => void history.refetch()}>Try again</Button>
        </p>
      ) : null}
      {hidden > 0 ? (
        <Button type="button" variant="text" size="text" className="min-h-8" onClick={() => { setAll(true); }}>
          Show {hidden} earlier {hidden === 1 ? 'step' : 'steps'}
        </Button>
      ) : null}
      <ol>
        {steps.slice(hidden).map((step, index) => (
          <li key={hidden + index} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 py-1 text-[0.8125rem]">
            <time dateTime={step.at} title={formatFull(step.at)} className="num pt-0.5 text-xs text-muted">{shortDay(step.at)}</time>
            <span className="min-w-0 break-words">
              <span className={hidden + index === steps.length - 1 ? 'font-bold' : undefined}>{step.what}</span>
              {step.detail ? <span className="text-xs text-muted"> {step.detail}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      {history.data?.items.some((event) => event.backfilled) ? (
        <p className="mt-2 text-xs text-muted">We hadn&rsquo;t started keeping a history when this job was found, so some steps may be missing.</p>
      ) : null}
    </>
  );
}
