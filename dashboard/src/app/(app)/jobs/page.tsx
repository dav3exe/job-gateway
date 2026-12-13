import { Suspense } from 'react';
import type { Metadata } from 'next';
import { z } from 'zod';
import { pagingParamsSchema, readPaging } from '@/lib/paging';
import { parseSources } from '@/lib/sources';
import { jobStatusSchema } from '@/schemas/gateway.schema';
import { JOB_SOURCES } from './job-sources';
import { JobsView } from './jobs-view';
import Loading from './loading';

export const metadata: Metadata = { title: 'Jobs · Job gateway' };

const paramsSchema = z.object({
  status: jobStatusSchema.catch('new').default('new'),
  /** jobs: posts to apply to. opportunities: leads to reach out to. */
  view: z.enum(['jobs', 'opportunities']).catch('jobs').default('jobs'),
  /** "pending": only jobs whose message waits for your approval, whatever their status. */
  draft: z.enum(['pending']).optional().catch(undefined),
  job: z.string().max(64).optional().catch(undefined),
  from: z.string().max(60).optional().catch(undefined),
  ...pagingParamsSchema,
});

async function JobsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const parsed = paramsSchema.parse(raw);
  return (
    <JobsView
      address={{
        status: parsed.status,
        view: parsed.view,
        draft: parsed.draft,
        selectedId: parsed.job,
        from: parseSources(parsed.from, JOB_SOURCES),
        paging: readPaging(parsed),
        pickForMe: raw.status === undefined && !parsed.draft,
      }}
    />
  );
}

/** The address is read on the server; the page's gateway data is read in the browser (JobsView). */
export default function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <JobsContent searchParams={searchParams} />
    </Suspense>
  );
}
